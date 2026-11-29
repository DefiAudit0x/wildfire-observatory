import { readFileSync } from "node:fs";
import ts from "typescript";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import jwt from "jsonwebtoken";
import express from "express";
import cookieParser from "cookie-parser";
import supertest from "supertest";
import { describe, expect, it, vi } from "vitest";

const dbState = vi.hoisted(() => ({
  result: { status: "empty" as "empty" | "ok" | "error" | "no-db", reports: [] as any[] },
  confirmation: { status: "no_db" as "no_db" | "error" },
}));
// Mirror getPublicReportsWire's documented generation cache: repeated page
// reads return the same sanitized array until the database result changes.
const wireCache = vi.hoisted(() => new WeakMap<object, { status: "ok"; reports: Record<string, unknown>[] }>());
const meshBroadcast = vi.hoisted(() => vi.fn());

vi.mock("../server/mesh.js", () => ({
  meshHub: { broadcast: meshBroadcast },
}));

vi.mock("../server/db.js", () => ({
  getReportsDbResult: vi.fn(async () => dbState.result),
  // v2.4.0 (S-H2): the route serves the pre-sanitized wire — the mock mirrors
  // the real gate (validate → sanitize) so the 503-on-invalid-dataset test
  // still exercises the route's honest-failure semantics.
  getPublicReportsWire: vi.fn(async () => {
    if (dbState.result.status !== "ok") return dbState.result;
    const cached = wireCache.get(dbState.result);
    if (cached) return cached;
    const clusterable = (r: any) =>
      Boolean(r) && typeof r.id === "string" && r.id.length > 0 &&
      Number.isFinite(r.lat) && r.lat >= -90 && r.lat <= 90 &&
      Number.isFinite(r.lng) && r.lng >= -180 && r.lng <= 180 &&
      typeof r.timestamp === "string" && !Number.isNaN(Date.parse(r.timestamp)) &&
      Number.isInteger(r.consensusCount) && r.consensusCount >= 0 &&
      ["low", "medium", "high", "critical"].includes(r.severity) &&
      ["pending", "verified", "rejected", "resolved"].includes(r.status);
    if (!dbState.result.reports.every(clusterable)) return { status: "error" as const };
    const sanitize = (report: any) => {
      if (!report) return report;
      const { reporterPhone: _rp, reporterName: _rn, reporterBadgeCode: _rbc, deviceId: _did, image: _img, clientGeneratedId: _cgid, ...safe } = report;
      if (safe.hasImage === undefined && typeof report.image === "string" && report.image.length > 0) safe.hasImage = true;
      return safe;
    };
    const wire = { status: "ok" as const, reports: dbState.result.reports.map(sanitize) };
    wireCache.set(dbState.result, wire);
    return wire;
  }),
  getReportImageDataUrl: vi.fn(async () => null),
  getReportPrivate: vi.fn(async () => null),
  sanitizePublicReport: (report: any) => {
    if (!report) return report;
    const { reporterPhone: _rp, reporterName: _rn, reporterBadgeCode: _rbc, deviceId: _did, image: _img, clientGeneratedId: _cgid, ...safe } = report;
    if (safe.hasImage === undefined && typeof report.image === "string" && report.image.length > 0) safe.hasImage = true;
    return safe;
  },
  saveReportWithIdempotency: vi.fn(async (report: any) => report.clientGeneratedId === "cg-durable-0001"
    ? { status: "existing", report: { ...report, id: "rep-durable-1" } }
    : { status: "saved", report }),
  lookupReportIdempotency: vi.fn(async () => ({ status: "missing" })),
}));

// ARC-H1: the confirm route now speaks to the durable principal ledger, not
// confirmReportInFirestore — mock the module the route actually consumes.
vi.mock("../server/confirmation-ledger.js", () => ({
  confirmReportWithPrincipal: vi.fn(async () => dbState.confirmation as any),
}));

const { default: reportsRouter } = await import("../server/routes/reports.js");

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser()); // ARC-H1: the principal contract reads cookies
  app.use("/api/reports", reportsRouter);
  return app;
}

describe("reports database result semantics", () => {
  it("round2 F011: no database is unavailable, distinct from an empty collection", async () => {
    dbState.result = { status: "no-db", reports: [] };
    expect((await supertest(createApp()).get("/api/reports")).status).toBe(503);
    dbState.result = { status: "empty", reports: [] };
    const healthy = await supertest(createApp()).get("/api/reports");
    expect(healthy.status).toBe(200);
    expect(healthy.body).toEqual([]);
  });
  it("returns 503 instead of silently serving memory data when Firestore fails", async () => {
    dbState.result = { status: "error", reports: [] };
    const res = await supertest(createApp()).get("/api/reports");

    expect(res.status).toBe(503);
    expect(res.body.error).toContain("unavailable");
  });

  it("returns 503 when the database report dataset fails coordinate/status validation", async () => {
    dbState.result = {
      status: "ok",
      reports: [{ id: "bad-report", lat: "not-a-number", lng: 7.6, severity: "medium", status: "pending", timestamp: new Date().toISOString(), consensusCount: 1 }],
    };
    const res = await supertest(createApp()).get("/api/reports");

    expect(res.status).toBe(503);
  });

  it("resolves a retry from the durable report result by clientGeneratedId", async () => {
    const durable = {
      id: "rep-durable-1",
      clientGeneratedId: "cg-durable-0001",
      lat: 36.75,
      lng: 7.6,
      locationName: "غابة محفوظة",
      wilaya: "الجزائر - عنابة (Algérie - Annaba)",
      description: "بلاغ محفوظ لاختبار idempotency الدائم",
      severity: "medium",
      status: "pending",
      consensusCount: 1,
    };
    dbState.result = { status: "ok", reports: [durable] };

    const res = await supertest(createApp()).post("/api/reports").send({
      ...durable,
      clientGeneratedId: durable.clientGeneratedId,
    });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(durable.id);
    expect(res.body.clientGeneratedId).toBeUndefined();
  });

  it("returns 503 without RAM mutation or broadcast when durable confirmation fails", async () => {
    const { createPublicPrincipalToken, PUBLIC_PRINCIPAL_COOKIE } = await import(
      "../server/public-principal.js"
    );
    dbState.confirmation = { status: "error" };
    meshBroadcast.mockClear();

    // ARC-H1: the endpoint requires the server-issued public principal.
    // v2.3.0: no demo seed exists to mutate — the assertion is that the
    // failure surfaces as a 503 and nothing is broadcast as confirmed.
    const res = await supertest(createApp())
      .post("/api/reports/rep-1/confirm")
      .set("Cookie", `${PUBLIC_PRINCIPAL_COOKIE}=${createPublicPrincipalToken("subject-durable-test" as any)}`)
      .send({ deviceId: "consensus-failure-device" });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe("CONSENSUS_DURABILITY_UNAVAILABLE");
    expect(meshBroadcast).not.toHaveBeenCalled();
    dbState.confirmation = { status: "no_db" };
  });

  it("answers 404 on no_db — without a database no reports exist, honestly (v2.3.0)", async () => {
    const { createPublicPrincipalToken, PUBLIC_PRINCIPAL_COOKIE } = await import(
      "../server/public-principal.js"
    );
    dbState.confirmation = { status: "no_db" };
    meshBroadcast.mockClear();

    // The old dev fallback confirmed votes against fabricated demo rows.
    // With the seed purged there is nothing to confirm against — the route
    // must NOT pretend a vote was recorded.
    const res = await supertest(createApp())
      .post("/api/reports/rep-1/confirm")
      .set("Cookie", `${PUBLIC_PRINCIPAL_COOKIE}=${createPublicPrincipalToken("subject-no-db-test" as any)}`)
      .send({ deviceId: "no-db-device" });

    expect(res.status).toBe(404);
    expect(res.body.error).toContain("not found");
    expect(meshBroadcast).not.toHaveBeenCalled();
    dbState.confirmation = { status: "no_db" };
  });
});


describe("round2 F016: bounded native report pages", () => {
  const report = { id: "page-report", lat: 36.8, lng: 7.5, severity: "medium", status: "pending", timestamp: "2026-11-29T00:00:00Z", consensusCount: 0 };
  it("CR-06: two native refreshes fit production middleware while retaining the byte cap", async () => {
    const source = readFileSync("server/server.ts", "utf8");
    const start = source.indexOf("function generalLimiterKey");
    const end = source.indexOf("\n// ARC-L02", start);
    const code = ts.transpileModule(source.slice(start, end) + "\nreturn generalLimiter;", { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const limiter = new Function("rateLimit", "ipKeyGenerator", "jwt", "config", code)(rateLimit, ipKeyGenerator, jwt, { jwtSecret: "test", generalLimitMax: 100 });
    const app = express(); app.use(limiter); app.use("/api/reports", reportsRouter);
    app.get(["/api/sos", "/api/safezones", "/api/wilayas"], (_req, res) => res.json([]));
    dbState.result = { status: "ok", reports: Array.from({ length: 5000 }, (_, i) => ({ ...report, id: `refresh-${i}`, description: "حريق".repeat(700) })) };
    for (let refresh = 0; refresh < 2; refresh++) {
      let next: number | null = 0; let snapshot = ""; const ids: string[] = [];
      while (next !== null) {
        const res = await supertest(app).get(`/api/reports?page=${next}${snapshot ? `&snapshot=${snapshot}` : ""}`);
        expect(res.status).toBe(200);
        expect(Buffer.byteLength(res.text)).toBeLessThanOrEqual(512 * 1024);
        ids.push(...res.body.reports.map((r: { id: string }) => r.id));
        snapshot = res.body.snapshot; next = res.body.nextOffset;
      }
      expect(ids).toEqual(dbState.result.reports.map((r: { id: string }) => r.id));
      for (const path of ["sos", "safezones", "wilayas"]) expect((await supertest(app).get(`/api/${path}`)).status).toBe(200);
    }
  });
  it("transfers all 5000 reports in pages below the native response ceiling", async () => {
    dbState.result = { status: "ok", reports: Array.from({ length: 5000 }, (_, i) => ({ ...report, id: `report-${i}`, description: "حريق".repeat(500) })) };
    const ids: string[] = []; let next: number | null = 0; let snapshot = "";
    while (next !== null) {
      const res = await supertest(createApp()).get(`/api/reports?page=${next}${snapshot ? `&snapshot=${snapshot}` : ""}`);
      expect(res.status).toBe(200);
      expect(Buffer.byteLength(res.text)).toBeLessThan(1024 * 1024);
      expect(res.body.reports.length).toBeGreaterThan(0);
      ids.push(...res.body.reports.map((r: { id: string }) => r.id));
      snapshot = res.body.snapshot;
      next = res.body.nextOffset;
    }
    expect(ids).toEqual(dbState.result.reports.map((r: { id: string }) => r.id));
  });
  it("keeps the browser array contract and refuses mixed snapshot pages", async () => {
    dbState.result = { status: "ok", reports: [report] };
    expect((await supertest(createApp()).get('/api/reports')).body).toHaveLength(1);
    const first = await supertest(createApp()).get('/api/reports?page=0');
    expect(first.body.nextOffset).toBeNull();
    dbState.result = { status: "ok", reports: [{ ...report, id: "replacement" }] };
    expect((await supertest(createApp()).get(`/api/reports?page=1&snapshot=${first.body.snapshot}`)).status).toBe(409);
  });
  it("returns an honest empty page and rejects invalid offsets", async () => {
    dbState.result = { status: "empty", reports: [] };
    const empty = await supertest(createApp()).get('/api/reports?page=0');
    expect(empty.body).toMatchObject({ reports: [], nextOffset: null });
    for (const page of ['-1', 'NaN', '5001']) expect((await supertest(createApp()).get(`/api/reports?page=${page}`)).status).toBe(400);
  });
});
