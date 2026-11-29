import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import supertest from "supertest";
import volunteersRouter from "../server/routes/volunteers.js";
import { generateAdminToken } from "../server/middleware.js";
import * as fs from "../server/fs.js";
import { createHash } from "node:crypto";

type Doc = Record<string, any>;
type State = { docs: Map<string, Doc>; queue: Promise<void>; available: boolean };
const state = vi.hoisted<State>(() => ({ docs: new Map(), queue: Promise.resolve(), available: true }));

vi.mock("../server/firebase.js", () => ({
  getDb: () => state.available ? createDb() : null,
  isAdminDb: () => true,
}));

function snapshot(path: string) {
  const data = state.docs.get(path);
  return { exists: Boolean(data), id: path.split("/").at(-1), data: () => data };
}

function createDb() {
  return {
    collection(name: string) {
      // Fix 43 (VOL-3): collectionGet needs a chainable query — the old
      // stub had only doc(), so every ordered read threw and loadRegs fell
      // back to stale memory on both old and new code.
      const queryDocs = (field?: string) => {
        const docs = [...state.docs.entries()]
          .filter(([path]) => path.startsWith(`${name}/`))
          .map(([path, data]) => ({ id: path.split("/").at(-1)!, data }));
        if (field) docs.sort((a, b) => String(b.data[field] ?? "").localeCompare(String(a.data[field] ?? "")));
        return docs;
      };
      const snapshot = (docs: Array<{ id: string; data: Doc }>) => ({
        empty: docs.length === 0,
        docs: docs.map((d) => ({ id: d.id, data: () => d.data })),
      });
      return {
        doc(id: string) {
          const path = `${name}/${id}`;
          return { id, path };
        },
        orderBy(field: string, _dir: "asc" | "desc" = "desc") {
          const docs = queryDocs(field);
          return {
            limit(n: number) {
              return { get: async () => snapshot(docs.slice(0, n)) };
            },
            get: async () => snapshot(docs),
          };
        },
        limit(n: number) {
          const docs = queryDocs();
          return { get: async () => snapshot(docs.slice(0, n)) };
        },
        get: async () => snapshot(queryDocs()),
      };
    },
    async runTransaction<T>(callback: (tx: any) => Promise<T>): Promise<T> {
      const previous = state.queue;
      let release!: () => void;
      state.queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const writes: Array<{ kind: "create" | "set" | "update"; path: string; data: Doc }> = [];
      const tx = {
        get: async (ref: { path: string }) => snapshot(ref.path),
        create: (ref: { path: string }, data: Doc) => {
          if (state.docs.has(ref.path)) throw new Error(`Document already exists: ${ref.path}`);
          writes.push({ kind: "create", path: ref.path, data });
        },
        set: (ref: { path: string }, data: Doc) => writes.push({ kind: "set", path: ref.path, data }),
        update: (ref: { path: string }, data: Doc) => writes.push({ kind: "update", path: ref.path, data }),
      };
      try {
        const result = await callback(tx);
        for (const write of writes) {
          if (write.kind === "update") state.docs.set(write.path, { ...state.docs.get(write.path), ...write.data });
          else state.docs.set(write.path, write.data);
        }
        return result;
      } finally {
        release();
      }
    },
  };
}

function createVolunteersApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use("/api/volunteer", volunteersRouter);
  return app;
}

const VALID_PHONE = "0550123456";
let ipCounter = 0;
const nextIp = () => `198.51.100.${++ipCounter}`;

describe("POST /api/volunteer/register", () => {
  const app = createVolunteersApp();

  it.each([
    ["0912345678", "+218912345678", "Maroc - Rabat-Salé-Kénitra"],
    ["0812345678", "+218812345678", "Blida"],
  ])("CR2-06: phone pattern determines the country for %s in %s", async (phone, canonical, wilaya) => {
    const first = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp())
      .send({ fullName: "First Pattern Volunteer", phone, wilaya });
    expect(first.status).toBe(200);
    const stored = state.docs.get(`volunteerRegistrations/${first.body.id}`);
    expect(stored?.phoneHash).toBe(createHash("sha256").update(canonical).digest("hex"));
    const duplicate = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp())
      .send({ fullName: "Different Pattern Volunteer", phone: canonical, wilaya });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error).toContain("phone");
  });

  it("CR2-07: honors a legacy raw-phone reservation with a different name", async () => {
    const phone = "0550123456";
    const phoneHash = createHash("sha256").update(phone).digest("hex");
    state.docs.set("volunteerRegistrations/legacy", { id: "legacy", status: "pending", phoneHash, wilaya: "Blida" });
    state.docs.set(`volunteerRegistrationUniqueness/phone-${phoneHash}`, { kind: "phone", registrationId: "legacy" });
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp())
      .send({ fullName: "Different Legacy Name", phone, wilaya: "Blida" });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("phone");
  });

  it.each([
    ["0550123456", "+213550123456", "Blida"],
    ["0612345678", "+212612345678", "Maroc - Rabat"],
    ["22123456", "+21622123456", "Tunisie - Tunis"],
    ["0912345678", "+218912345678", "Libye - Tripoli"],
  ])("CR3-02: international %s honors the legacy national reservation", async (national, international, wilaya) => {
    const phoneHash = createHash("sha256").update(national).digest("hex");
    state.docs.set("volunteerRegistrations/legacy", { id: "legacy", status: "pending", phoneHash, wilaya });
    state.docs.set(`volunteerRegistrationUniqueness/phone-${phoneHash}`, { kind: "phone", registrationId: "legacy" });
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp())
      .send({ fullName: "International Legacy Volunteer", phone: international, wilaya });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("phone");
  });

  it("CR4-02: a legacy Libyan phone remains reserved when the submitted wilaya is Algerian", async () => {
    const phone = "0912345678";
    const phoneHash = createHash("sha256").update(phone).digest("hex");
    state.docs.set("volunteerRegistrations/legacy", { id: "legacy", status: "pending", phoneHash, wilaya: "Libye - Tripoli" });
    state.docs.set(`volunteerRegistrationUniqueness/phone-${phoneHash}`, { kind: "phone", registrationId: "legacy" });
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp())
      .send({ fullName: "Different Legacy Name", phone, wilaya: "Blida" });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("phone");
  });

  it("CR4-01: an explicit Algerian phone remains reserved with a Tunisian wilaya", async () => {
    const phone = "0550123456";
    const phoneHash = createHash("sha256").update(phone).digest("hex");
    state.docs.set("volunteerRegistrations/legacy", { id: "legacy", status: "pending", phoneHash, wilaya: "Blida" });
    state.docs.set(`volunteerRegistrationUniqueness/phone-${phoneHash}`, { kind: "phone", registrationId: "legacy" });
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp())
      .send({ fullName: "Different Legacy Name", phone: "+213550123456", wilaya: "Tunisie - Tunis" });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("phone");
  });

  it("CR3-03: national digits can register in different countries without replacing the first reservation", async () => {
    const register = (phone: string, wilaya: string, fullName: string) => supertest(app).post("/api/volunteer/register")
      .set("x-forwarded-for", nextIp()).send({ fullName, phone, wilaya });
    const ma = await register("0550123456", "Maroc - Rabat", "Moroccan Volunteer");
    expect(ma.status).toBe(200);
    const rawKey = `volunteerRegistrationUniqueness/phone-${createHash("sha256").update("0550123456").digest("hex")}`;
    const dz = await register("0550123456", "Blida", "Algerian Volunteer");
    expect(dz.status).toBe(200);
    expect(state.docs.get(rawKey)?.registrationId).toBe(ma.body.id);
    for (const [phone, wilaya] of [
      ["0550123456", "Blida"],
      ["+213550123456", "Blida"],
      ["0550123456", "Maroc - Rabat"],
      ["+212550123456", "Maroc - Rabat"],
    ]) {
      const repeat = await register(phone, wilaya, "Different Repeat Name");
      expect(repeat.status).toBe(409);
      expect(repeat.body.error).toContain("phone");
    }
  });

  it.each([
    ["0550123456", "+213550123456"],
    ["+213550123456", "0550123456"],
    ["0550123456", "0550123456"],
  ])("CR3-02/03: same-country forms %s then %s remain duplicates", async (first, second) => {
    const register = (phone: string, fullName: string) => supertest(app).post("/api/volunteer/register")
      .set("x-forwarded-for", nextIp()).send({ fullName, phone, wilaya: "Blida" });
    expect((await register(first, "First Canonical Volunteer")).status).toBe(200);
    const repeat = await register(second, "Second Canonical Volunteer");
    expect(repeat.status).toBe(409);
    expect(repeat.body.error).toContain("phone");
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    state.docs.clear();
    state.queue = Promise.resolve();
    state.available = true;
    vi.spyOn(fs, "docSet").mockResolvedValue(true);
  });

  it.each(["22123456", "+21622123456"])("round2 F005: accepts Tunisian format %s", async (phone) => {
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "Tunis Volunteer", phone, wilaya: "Tunis",
    });
    expect(res.status).toBe(200);
  });
  it.each([
    ["22123456", "+21622123456", "Tunisie - Tunis"],
    ["0550123456", "+213550123456", "الجزائر - البليدة"],
    ["0612345678", "+212612345678", "Maroc - Rabat"],
    ["0912345678", "+218912345678", "Libye - Tripoli"],
  ])("CR-08: local %s and international %s reserve the same phone", async (local, international, wilaya) => {
    const register = (phone: string, fullName: string) => supertest(app).post("/api/volunteer/register")
      .set("x-forwarded-for", nextIp()).send({ fullName, phone, wilaya });
    expect((await register(local, "First Volunteer")).status).toBe(200);
    expect((await register(international, "Different Volunteer")).status).toBe(409);
  });
  it("rejects an invalid phone number format", async () => {
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر حماية",
      phone: "aaaaaa",
      wilaya: "الجزائر - تيبازة",
    });
    expect(res.status).toBe(400);
  });

  // Fix 29 (VOL-1): the server schema is the backstop — it still rejects a
  // spaced phone with 400. The client normalizes before sending, so a
  // spaced number never reaches the server from the form anymore.
  it("still rejects a spaced phone number (server backstop)", async () => {
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر حماية",
      phone: "0550 123 456",
      wilaya: "الجزائر - تيبازة",
    });
    expect(res.status).toBe(400);
  });

  it("rejects foreign non-Maghreb numbers", async () => {
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر حماية",
      phone: "+33612345678",
      wilaya: "الجزائر - تيبازة",
    });
    expect(res.status).toBe(400);
  });

  it("registers with a valid Maghreb number, storing an unguessable id", async () => {
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر حماية",
      phone: VALID_PHONE,
      wilaya: "الجزائر - تيبازة",
    });
    expect(res.status).toBe(200);
    expect(res.body.id).toMatch(/^reg-[0-9a-f]{12}$/);
  });

  it("rejects a duplicate phone number with 409", async () => {
    const first = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر حماية",
      phone: VALID_PHONE,
      wilaya: "الجزائر - البليدة",
    });
    expect(first.status).toBe(200);
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر حماية 2",
      phone: VALID_PHONE,
      wilaya: "الجزائر - عنابة",
    });
    expect(res.status).toBe(409);
  });

  it("answers honeypot submissions with a fake success, not a real registration", async () => {
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "بوت غبي",
      phone: "0555123456",
      wilaya: "الجزائر - باتنة",
      website: "spam.ru",
    });
    expect(res.status).toBe(200);
    expect(res.body.id).toMatch(/^reg-fake-[0-9a-f]{8}$/);
  });

  it("rejects a duplicate email (hashed lookup, no PII decryption needed)", async () => {
    const first = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر بريد 1",
      phone: "0731311111",
      email: "dup-email@example.com",
      wilaya: "الجزائر - الجزائر",
    });
    expect(first.status).toBe(200);
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر بريد 2",
      phone: "0731312222",
      email: "DUP-EMAIL@example.com",
      wilaya: "الجزائر - تيبازة",
    });
    expect(res.status).toBe(409);
  });

  it("rejects the same name+wilaya within 30 days (normalized hash)", async () => {
    const first = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "أحمد بن عمر",
      phone: "0731313333",
      wilaya: "الجزائر - وهران",
    });
    expect(first.status).toBe(200);
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "   أحمد بن عمر ",
      phone: "0731314444",
      wilaya: "الجزائر - وهران",
    });
    expect(res.status).toBe(409);
  });

  it("fails closed when durable Firestore persistence fails", async () => {
    state.available = false;
    const res = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "فشل حفظ",
      phone: "0731315555",
      wilaya: "الجزائر - الجلفة",
    });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "Database not available" });
  });
});

describe("POST /api/volunteer/:id/approve", () => {
  const app = createVolunteersApp();
  const adminToken = generateAdminToken();

  it("rejects unauthenticated approval requests", async () => {
    const res = await supertest(app).post("/api/volunteer/reg-123456/approve").send({ status: "approved" });
    expect(res.status).toBe(401);
  });

  it("rejects invalid badge code formats", async () => {
    const res = await supertest(app)
      .post("/api/volunteer/reg-123456/approve")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "approved", assignedCode: "bad code!!" });
    expect(res.status).toBe(400);
  });

  it("rejects malformed registration ids (path traversal chars)", async () => {
    const res = await supertest(app)
      .post("/api/volunteer/abc.def%2F..%2Fetc/approve")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "approved" });
    expect([400, 404]).toContain(res.status);
  });
});

describe("Fix 43 (VOL-3): a successful empty DB refresh clears removed registrations", () => {
  const app = createVolunteersApp();
  const adminToken = generateAdminToken();

  beforeEach(() => {
    vi.restoreAllMocks();
    state.docs.clear();
    state.queue = Promise.resolve();
    state.available = true;
  });

  it("returns [] on /pending after the only registration is removed outside this process", async () => {
    const created = await supertest(app).post("/api/volunteer/register").set("x-forwarded-for", nextIp()).send({
      fullName: "مختبر حماية",
      phone: VALID_PHONE,
      wilaya: "الجزائر - تيبازة",
    });
    expect(created.status).toBe(200);
    const regId = created.body.id as string;
    expect(state.docs.has(`volunteerRegistrations/${regId}`)).toBe(true);

    const before = await supertest(app).get("/api/volunteer/pending").set("Authorization", `Bearer ${adminToken}`);
    expect(before.status).toBe(200);
    expect(before.body).toHaveLength(1);

    // Removed outside this process (another admin / direct DB edit).
    state.docs.delete(`volunteerRegistrations/${regId}`);
    // The collection cache (30 s TTL) is a separate mechanism — invalidate
    // it so this test exercises loadRegs, not the cache.
    fs.invalidateCollectionCache("volunteerRegistrations");

    const after = await supertest(app).get("/api/volunteer/pending").set("Authorization", `Bearer ${adminToken}`);
    expect(after.status).toBe(200);
    expect(after.body).toHaveLength(0);
  });
});
