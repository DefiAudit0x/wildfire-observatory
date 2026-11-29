import { describe, expect, it, vi } from "vitest";

type StoredDoc = Record<string, unknown>;

type FakeState = {
  docs: Map<string, StoredDoc>;
  queue: Promise<void>;
  failNextTransaction: boolean;
};

const state = vi.hoisted<FakeState>(() => ({ docs: new Map(), queue: Promise.resolve(), failNextTransaction: false }));

vi.mock("../server/firebase.js", () => ({
  getDb: () => createAdminDb(),
  isAdminDb: () => true,
}));

function key(collection: string, id: string): string {
  return `${collection}/${id}`;
}

function snapshotFor(path: string) {
  const data = state.docs.get(path);
  return {
    exists: Boolean(data),
    id: path.split("/").at(-1),
    data: () => data,
  };
}

function createAdminDb() {
  return {
    collection(collectionName: string) {
      return {
        doc(id: string) {
          const path = key(collectionName, id);
          return {
            id,
            get: async () => snapshotFor(path),
            path,
          };
        },
        where(field: string, operator: string, value: unknown) {
          return {
            limit(count: number) {
              return { kind: "query", collectionName, field, operator, value, count };
            },
          };
        },
      };
    },
    async runTransaction<T>(callback: (tx: any) => Promise<T>): Promise<T> {
      const previous = state.queue;
      let release!: () => void;
      state.queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        const writes: Array<{ kind: "create" | "update" | "set"; path: string; data: StoredDoc }> = [];
        if (state.failNextTransaction) {
          state.failNextTransaction = false;
          throw new Error("simulated transaction failure before commit");
        }
        const tx = {
          get: async (ref: { path?: string; kind?: string; collectionName?: string; field?: string; value?: unknown; count?: number }) => {
            if (ref.kind === "query") {
              const matches = [...state.docs.entries()]
                .filter(([path, data]) => path.startsWith(`${ref.collectionName}/`) && data[ref.field!] === ref.value)
                .slice(0, ref.count ?? 2)
                .map(([path, data]) => ({ id: path.split("/").at(-1), ref: { path }, data: () => data }));
              return { size: matches.length, empty: matches.length === 0, docs: matches };
            }
            return snapshotFor(ref.path!);
          },
          create: (ref: { path: string }, data: StoredDoc) => writes.push({ kind: "create", path: ref.path, data }),
          set: (ref: { path: string }, data: StoredDoc) => writes.push({ kind: "set", path: ref.path, data }),
          update: (ref: { path: string }, data: StoredDoc) => writes.push({ kind: "update", path: ref.path, data }),
        };
        const result = await callback(tx);
        for (const write of writes) {
          state.docs.set(write.path, write.kind === "update"
            ? { ...state.docs.get(write.path), ...write.data }
            : write.data);
        }
        return result;
      } finally {
        release();
      }
    },
  };
}

const { saveReportWithIdempotency, migrateLegacyReportRow } = await import("../server/db.js");
const { canonicalReportFingerprint } = await import("../server/reportFingerprint.js");

function report(clientGeneratedId: string, id: string): {
  id: string;
  clientGeneratedId: string;
  lat: number;
  lng: number;
  locationName: string;
  wilaya: string;
  description: string;
  severity: "low" | "medium" | "high" | "critical";
  reporterType: "citizen" | "volunteer" | "official";
  timestamp: string;
} {
  return {
    id,
    clientGeneratedId,
    lat: 36.75,
    lng: 7.6,
    locationName: "Atomic test location",
    wilaya: "الجزائر - عنابة (Algérie - Annaba)",
    description: "بلاغ اختبار transaction الذرية",
    severity: "medium",
    reporterType: "citizen",
    timestamp: new Date().toISOString(),
  };
}

function badgeTrust(code: string, baseReport: ReturnType<typeof report>) {
  return {
    code,
    reporterType: "official" as const,
    wilaya: baseReport.wilaya,
    trustedReport: { ...baseReport, status: "verified", consensusCount: 10 },
  };
}

describe("durable report idempotency transaction", () => {
  it("converges concurrent first submissions to one durable report", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-atomic-concurrent-0001";
    const [first, second] = await Promise.all([
      saveReportWithIdempotency(report(id, "rep-atomic-a"), "sha256-fingerprint-a", () => ""),
      saveReportWithIdempotency(report(id, "rep-atomic-b"), "sha256-fingerprint-a", () => ""),
    ]);

    expect([first.status, second.status].sort()).toEqual(["existing", "saved"]);
    const savedResult = first.status === "saved" ? first : second;
    expect(savedResult.status).toBe("saved");
    if (savedResult.status !== "saved") throw new Error("expected one concurrent transaction to save");
    expect([...state.docs.keys()]).toEqual([
      `reports/${savedResult.report.id}`,
      `reportIdempotency/${id}`,
    ]);
  });

  it("normalizes undefined only in the Firestore persistence copy", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-persistence-normalization-0001";
    const original = {
      ...report(id, "rep-persistence-normalization"),
      image: undefined,
      aiVerification: { confidence: 99, optionalReason: undefined },
    };
    const fingerprint = "sha256-before-persistence-normalization";

    const result = await saveReportWithIdempotency(original, fingerprint, () => "");

    expect(result).toMatchObject({ status: "saved", report: { id: original.id, image: undefined } });
    const persisted = state.docs.get(`reports/${original.id}`) as Record<string, unknown>;
    expect(persisted).not.toHaveProperty("image");
    expect(persisted.aiVerification).toEqual({ confidence: 99 });
    expect(state.docs.get(`reportIdempotency/${id}`)).toMatchObject({ fingerprint, reportId: original.id });
  });

  it("backfills exactly one legacy report inside the transaction", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-one-0001";
    const legacy = report(id, "rep-legacy-one");
    const canonical = (value: any) => `${value.description}|${value.severity}`;
    state.docs.set(`reports/${legacy.id}`, { ...legacy, idempotencyFingerprint: canonical(legacy) });

    const result = await saveReportWithIdempotency(legacy, canonical(legacy), canonical);

    expect(result).toMatchObject({ status: "existing", report: { id: legacy.id } });
    expect(state.docs.get(`reports/${legacy.id}`)).not.toHaveProperty("clientGeneratedId");
    expect(state.docs.get(`reportIdempotency/${id}`)).toMatchObject({ reportId: legacy.id });
    expect([...state.docs.keys()].filter((path) => path.startsWith("reports/"))).toEqual([`reports/${legacy.id}`]);
  });

  it("rejects a legacy report with a different canonical fingerprint without binding", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-mismatch-0001";
    const legacy = report(id, "rep-legacy-mismatch");
    const canonical = (value: any) => `${value.description}|${value.severity}`;
    state.docs.set(`reports/${legacy.id}`, { ...legacy, idempotencyFingerprint: canonical(legacy) });

    const result = await saveReportWithIdempotency(
      { ...legacy, description: "different canonical body" },
      "different-fingerprint",
      canonical,
    );

    expect(result).toMatchObject({ status: "same_id_different_body", report: { id: legacy.id } });
    expect(state.docs.has(`reportIdempotency/${id}`)).toBe(false);
    expect(state.docs.has("reports/rep-legacy-mismatch-replacement")).toBe(false);
  });

  it("returns integrity failure for duplicate legacy reports without writing a third report or key", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-duplicate-0001";
    state.docs.set("reports/legacy-a", report(id, "legacy-a"));
    state.docs.set("reports/legacy-b", report(id, "legacy-b"));

    const result = await saveReportWithIdempotency(report(id, "rep-legacy-new"), "legacy-fingerprint", () => "");

    expect(result).toEqual({ status: "integrity_failure" });
    expect(state.docs.has(`reportIdempotency/${id}`)).toBe(false);
    expect(state.docs.has("reports/rep-legacy-new")).toBe(false);
  });

  it("privacy-splits duplicate legacy keys without binding the key or losing the integrity guard", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-migration-duplicate-0001";
    const first = { ...report(id, "legacy-migration-a"), reporterName: "First Reporter", reporterPhone: "+213555000001", reporterBadgeCode: "BADGE-A", deviceId: "device-a", image: "data:image/jpeg;base64,Zmlyc3Q=" };
    const second = { ...report(id, "legacy-migration-b"), reporterName: "Second Reporter", reporterPhone: "+213555000002", reporterBadgeCode: "BADGE-B", deviceId: "device-b", image: "data:image/jpeg;base64,c2Vjb25k" };
    state.docs.set(`reports/${first.id}`, first);
    state.docs.set(`reports/${second.id}`, second);
    const db = createAdminDb() as unknown as import("firebase-admin/firestore").Firestore;

    await migrateLegacyReportRow(db, first.id, first, canonicalReportFingerprint);
    // A retry must also see duplicates while only one key has moved private.
    await expect(saveReportWithIdempotency(report(id, "legacy-migration-retry"), "retry-fingerprint", () => ""))
      .resolves.toEqual({ status: "integrity_failure" });
    await migrateLegacyReportRow(db, second.id, second, canonicalReportFingerprint);

    for (const legacy of [first, second]) {
      const publicDoc = state.docs.get(`reports/${legacy.id}`)!;
      expect(publicDoc).not.toHaveProperty("clientGeneratedId");
      expect(publicDoc).not.toHaveProperty("reporterName");
      expect(publicDoc).not.toHaveProperty("reporterPhone");
      expect(publicDoc).not.toHaveProperty("reporterBadgeCode");
      expect(publicDoc).not.toHaveProperty("deviceId");
      expect(publicDoc).not.toHaveProperty("image");
      expect(state.docs.get(`reportPrivate/${legacy.id}`)).toMatchObject({
        clientGeneratedId: id,
        reporterName: legacy.reporterName,
        reporterPhone: legacy.reporterPhone,
        reporterBadgeCode: legacy.reporterBadgeCode,
        deviceId: legacy.deviceId,
      });
      expect(state.docs.get(`reportImages/${legacy.id}`)).toMatchObject({ image: legacy.image });
    }
    expect(state.docs.has(`reportIdempotency/${id}`)).toBe(false);

    const retry = await saveReportWithIdempotency(report(id, "legacy-migration-retry"), "retry-fingerprint", () => "");
    expect(retry).toEqual({ status: "integrity_failure" });
    expect(state.docs.has(`reportIdempotency/${id}`)).toBe(false);
    expect(state.docs.has("reports/legacy-migration-retry")).toBe(false);
  });

  it("preserves an existing reporter identity when re-migrating a duplicate key", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-existing-private-0001";
    const legacy = report(id, "legacy-existing-private");
    const identity = {
      reportId: legacy.id,
      reporterName: "Existing Reporter",
      reporterPhone: "+213555000003",
      reporterBadgeCode: "EXISTING-BADGE",
      deviceId: "existing-device",
    };
    state.docs.set(`reports/${legacy.id}`, legacy);
    state.docs.set(`reportPrivate/${legacy.id}`, identity);
    state.docs.set("reports/legacy-existing-private-second", report(id, "legacy-existing-private-second"));
    const db = createAdminDb() as unknown as import("firebase-admin/firestore").Firestore;

    await migrateLegacyReportRow(db, legacy.id, legacy);

    expect(state.docs.get(`reportPrivate/${legacy.id}`)).toEqual({ ...identity, clientGeneratedId: id });
    const { clientGeneratedId: _key, ...publicDoc } = legacy;
    expect(state.docs.get(`reports/${legacy.id}`)).toEqual(publicDoc);
    expect(state.docs.has(`reportIdempotency/${id}`)).toBe(false);
  });

  it("keeps duplicate keys private with no pre-existing private document or reporter contact fields", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-no-contact-0001";
    const rows = [report(id, "legacy-no-contact-a"), report(id, "legacy-no-contact-b")];
    for (const row of rows) state.docs.set(`reports/${row.id}`, row);
    const db = createAdminDb() as unknown as import("firebase-admin/firestore").Firestore;

    for (const row of rows) {
      expect(state.docs.has(`reportPrivate/${row.id}`)).toBe(false);
      await migrateLegacyReportRow(db, row.id, row);
      expect(state.docs.get(`reports/${row.id}`)).not.toHaveProperty("clientGeneratedId");
      expect(state.docs.get(`reportPrivate/${row.id}`)).toEqual({ reportId: row.id, clientGeneratedId: id });
    }
    expect(state.docs.has(`reportIdempotency/${id}`)).toBe(false);
    await expect(saveReportWithIdempotency(report(id, "no-contact-retry"), "retry", () => ""))
      .resolves.toEqual({ status: "integrity_failure" });
    expect([...state.docs.keys()].filter((path) => path.startsWith("reports/"))).toHaveLength(2);
  });

  it.each([false, true])("preserves existing private fields during legacy backfill (public identity: %s)", async (hasPublicIdentity) => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-backfill-existing-private-0001";
    const legacy = report(id, "legacy-backfill-existing-private");
    const fingerprint = canonicalReportFingerprint(legacy);
    const identity = {
      reportId: legacy.id,
      reporterPhone: "+213555000004",
      reporterBadgeCode: "BACKFILL-BADGE",
      deviceId: "backfill-device",
    };
    state.docs.set(`reports/${legacy.id}`, {
      ...legacy, idempotencyFingerprint: fingerprint,
      ...(hasPublicIdentity ? { reporterName: "Legacy Reporter" } : {}),
    });
    state.docs.set(`reportPrivate/${legacy.id}`, identity);

    await expect(saveReportWithIdempotency(report(id, "backfill-existing-private-retry"), fingerprint, canonicalReportFingerprint))
      .resolves.toMatchObject({ status: "existing", report: { id: legacy.id } });

    expect(state.docs.get(`reportPrivate/${legacy.id}`)).toEqual({
      ...identity, ...(hasPublicIdentity ? { reporterName: "Legacy Reporter" } : {}),
    });
    const { clientGeneratedId: _key, ...publicDoc } = legacy;
    expect(state.docs.get(`reports/${legacy.id}`)).toEqual({ ...publicDoc, idempotencyFingerprint: fingerprint });
    expect(state.docs.get(`reportIdempotency/${id}`)).toMatchObject({ reportId: legacy.id, fingerprint });
  });

  it("backfills a single legacy key found only in its private shard", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-private-only-0001";
    const legacy = report(id, "legacy-private-only");
    const { clientGeneratedId: _key, ...publicDoc } = legacy;
    state.docs.set(`reports/${legacy.id}`, { ...publicDoc, idempotencyFingerprint: canonicalReportFingerprint(legacy) });
    state.docs.set(`reportPrivate/${legacy.id}`, { reportId: legacy.id, clientGeneratedId: id });

    await expect(saveReportWithIdempotency(report(id, "private-only-retry"), canonicalReportFingerprint(legacy), canonicalReportFingerprint))
      .resolves.toMatchObject({ status: "existing", report: { id: legacy.id } });
    expect(state.docs.get(`reportIdempotency/${id}`)).toMatchObject({ reportId: legacy.id });
    expect(state.docs.has("reports/private-only-retry")).toBe(false);
  });

  it("keeps a fingerprint-less migration unavailable across later severity edits", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-migration-fingerprint-0001";
    const legacy = report(id, "legacy-migration-fingerprint");
    state.docs.set(`reports/${legacy.id}`, legacy);
    const db = createAdminDb() as unknown as import("firebase-admin/firestore").Firestore;

    await migrateLegacyReportRow(db, legacy.id, legacy, canonicalReportFingerprint);
    state.docs.set(`reports/${legacy.id}`, { ...state.docs.get(`reports/${legacy.id}`), severity: "high" });

    const result = await saveReportWithIdempotency(legacy, canonicalReportFingerprint(legacy), canonicalReportFingerprint);

    expect(result).toEqual({ status: "error" });
    expect(state.docs.get(`reportIdempotency/${id}`)).toMatchObject({ reportId: legacy.id });
    expect(state.docs.get(`reportIdempotency/${id}`)).not.toHaveProperty("fingerprint");
    expect(state.docs.get(`reports/${legacy.id}`)).not.toHaveProperty("clientGeneratedId");
  });

  it("preserves a stored original fingerprint through migration and severity edits", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-stored-fingerprint-0001";
    const original = report(id, "legacy-stored-fingerprint");
    const fingerprint = canonicalReportFingerprint(original);
    const moderated = { ...original, severity: "high", idempotencyFingerprint: fingerprint };
    state.docs.set(`reports/${original.id}`, moderated);
    const db = createAdminDb() as unknown as import("firebase-admin/firestore").Firestore;

    await migrateLegacyReportRow(db, original.id, moderated);
    await expect(saveReportWithIdempotency(report(id, "stored-fingerprint-retry"), fingerprint, canonicalReportFingerprint))
      .resolves.toMatchObject({ status: "existing", report: { id: original.id, severity: "high" } });
    expect(state.docs.get(`reportIdempotency/${id}`)).toMatchObject({ reportId: original.id, fingerprint });
    expect(state.docs.get(`reports/${original.id}`)).not.toHaveProperty("clientGeneratedId");
    expect([...state.docs.keys()].filter((path) => path.startsWith("reports/"))).toHaveLength(1);
  });

  it("returns an unavailable result for an existing ledger without a fingerprint", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-no-fingerprint-0001";
    const original = report(id, "rep-legacy-no-fingerprint");
    state.docs.set(`reports/${original.id}`, { ...original, severity: "high" });
    state.docs.set(`reportIdempotency/${id}`, { reportId: original.id, clientGeneratedId: id });

    const result = await saveReportWithIdempotency(original, canonicalReportFingerprint(original), canonicalReportFingerprint);

    expect(result).toEqual({ status: "error" });
  });

  it("concurrent retries against one legacy report bind one key and create no duplicate", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-legacy-concurrent-0001";
    const legacy = report(id, "rep-legacy-concurrent");
    const canonical = (value: any) => `${value.description}|${value.severity}`;
    state.docs.set(`reports/${legacy.id}`, { ...legacy, idempotencyFingerprint: canonical(legacy) });

    const [first, second] = await Promise.all([
      saveReportWithIdempotency(legacy, canonical(legacy), canonical),
      saveReportWithIdempotency(legacy, canonical(legacy), canonical),
    ]);

    expect(first.status).toBe("existing");
    expect(second.status).toBe("existing");
    expect(state.docs.get(`reports/${legacy.id}`)).not.toHaveProperty("clientGeneratedId");
    expect(state.docs.get(`reportIdempotency/${id}`)).toMatchObject({ reportId: legacy.id });
    expect([...state.docs.keys()].filter((path) => path.startsWith("reports/"))).toEqual([`reports/${legacy.id}`]);
  });

  it("does not leave an orphan report or key when the transaction fails before commit", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.failNextTransaction = true;
    const id = "cg-legacy-crash-0001";
    const newReport = report(id, "rep-legacy-crash");

    const result = await saveReportWithIdempotency(newReport, "crash-fingerprint", () => "");

    expect(result).toEqual({ status: "error" });
    expect(state.docs.has(`reports/${newReport.id}`)).toBe(false);
    expect(state.docs.has(`reportIdempotency/${id}`)).toBe(false);
  });

  it("a failed transaction releases the queue so the next transaction runs", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.failNextTransaction = true;
    const id = "cg-queue-release-0001";
    const newReport = report(id, "rep-queue-release");

    const failed = await saveReportWithIdempotency(newReport, "queue-release-fingerprint", () => "");
    expect(failed).toEqual({ status: "error" });
    expect(state.docs.has(`reports/${newReport.id}`)).toBe(false);

    // With the old fake this second call hangs forever: the injected
    // failure threw before try/finally, so release() was never called
    // and the queue promise never resolved.
    const retried = await saveReportWithIdempotency(newReport, "queue-release-fingerprint", () => "");
    expect(retried.status).toBe("saved");
    expect(state.docs.has(`reports/${newReport.id}`)).toBe(true);
  });

  it("classifies same ID with a different canonical fingerprint without overwriting", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const id = "cg-atomic-mismatch-0001";
    const original = report(id, "rep-atomic-original");
    const initial = await saveReportWithIdempotency(original, "sha256-original", () => "");
    expect(initial.status).toBe("saved");
    if (initial.status !== "saved") throw new Error("expected initial transaction to save");

    await expect(saveReportWithIdempotency(report(id, "rep-atomic-replacement"), "sha256-different", () => ""))
      .resolves.toMatchObject({ status: "same_id_different_body", report: { id: initial.report.id } });

    const { clientGeneratedId: _key, ...publicOriginal } = original;
    expect(state.docs.get(`reports/${original.id}`)).toEqual(publicOriginal);
    expect(state.docs.has(`reports/rep-atomic-replacement`)).toBe(false);
  });

  it("grants the final badge use to only one concurrent new report", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("badgeCodes/OFFICIAL-LAST-USE", {
      isActive: true,
      type: "official",
      wilaya: "الجزائر - عنابة (Algérie - Annaba)",
      usedCount: 0,
      maxUses: 1,
    });
    const firstReport = { ...report("cg-badge-concurrent-0001", "rep-badge-concurrent-a"), reporterType: "official" as const, status: "pending", consensusCount: 1 };
    const secondReport = { ...report("cg-badge-concurrent-0002", "rep-badge-concurrent-b"), reporterType: "official" as const, status: "pending", consensusCount: 1 };

    const [first, second] = await Promise.all([
      saveReportWithIdempotency(firstReport, "badge-fingerprint-a", () => "", badgeTrust("OFFICIAL-LAST-USE", firstReport)),
      saveReportWithIdempotency(secondReport, "badge-fingerprint-b", () => "", badgeTrust("OFFICIAL-LAST-USE", secondReport)),
    ]);

    expect(first.status).toBe("saved");
    expect(second.status).toBe("saved");
    if (first.status !== "saved" || second.status !== "saved") throw new Error("expected both reports to be saved");
    expect([first.report.status, second.report.status].sort()).toEqual(["pending", "verified"]);
    expect([first.report.consensusCount, second.report.consensusCount].sort()).toEqual([1, 10]);
    expect(state.docs.get("badgeCodes/OFFICIAL-LAST-USE")?.usedCount).toBe(1);
  });

  it("does not consume another badge use for an idempotent retry", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("badgeCodes/OFFICIAL-IDEMPOTENT", {
      isActive: true,
      type: "official",
      usedCount: 0,
      maxUses: 2,
    });
    const original = report("cg-badge-idempotent-0001", "rep-badge-idempotent-a");
    const trust = badgeTrust("OFFICIAL-IDEMPOTENT", original);

    const first = await saveReportWithIdempotency(original, "badge-idempotent-fingerprint", () => "", trust);
    const retry = await saveReportWithIdempotency(
      report(original.clientGeneratedId, "rep-badge-idempotent-b"),
      "badge-idempotent-fingerprint",
      () => "",
      trust,
    );

    expect(first.status).toBe("saved");
    expect(retry.status).toBe("existing");
    expect(state.docs.get("badgeCodes/OFFICIAL-IDEMPOTENT")?.usedCount).toBe(1);
  });

  it("does not consume a badge use when the report transaction fails", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.failNextTransaction = true;
    state.docs.set("badgeCodes/OFFICIAL-TRANSACTION-FAILURE", {
      isActive: true,
      type: "official",
      usedCount: 0,
      maxUses: 1,
    });
    const newReport = report("cg-badge-transaction-failure", "rep-badge-transaction-failure");

    await expect(saveReportWithIdempotency(
      newReport,
      "badge-transaction-failure-fingerprint",
      () => "",
      badgeTrust("OFFICIAL-TRANSACTION-FAILURE", newReport),
    )).resolves.toEqual({ status: "error" });

    expect(state.docs.get("badgeCodes/OFFICIAL-TRANSACTION-FAILURE")?.usedCount).toBe(0);
    expect(state.docs.has(`reports/${newReport.id}`)).toBe(false);
  });
});
