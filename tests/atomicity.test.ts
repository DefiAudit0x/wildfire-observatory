import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { createTeamMemberToken, isTokenGenerationStale, verifyTeamMemberToken } from "../server/teamAuth.js";

type Doc = Record<string, any>;
type State = { docs: Map<string, Doc>; queue: Promise<void>; failNextTransaction: boolean };
const state = vi.hoisted<State>(() => ({ docs: new Map(), queue: Promise.resolve(), failNextTransaction: false }));

vi.mock("../server/firebase.js", () => ({
  getDb: () => createDb(),
  isAdminDb: () => true,
}));

// Sentinel stand-ins for the real FieldValue class so the fake harness can
// resolve arrayUnion/increment writes exactly like Firestore would.
vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {
    arrayUnion: (...values: any[]) => ({ __op: "arrayUnion", values }),
    arrayRemove: (...values: any[]) => ({ __op: "arrayRemove", values }),
    increment: (amount: number) => ({ __op: "increment", amount }),
    delete: () => ({ __op: "fieldDelete" }),
  },
}));

function snapshot(path: string) {
  const data = state.docs.get(path);
  return { exists: Boolean(data), id: path.split("/").at(-1), data: () => data };
}

const DELETE_FIELD = Symbol("delete-field");

function resolveSentinel(old: any, value: any): any {
  if (value && typeof value === "object" && (value as any).__op === "arrayUnion") {
    return [...(Array.isArray(old) ? old : []), ...((value as any).values ?? [])];
  }
  if (value && typeof value === "object" && (value as any).__op === "arrayRemove") {
    const remove = new Set((value as any).values ?? []);
    return (Array.isArray(old) ? old : []).filter((v: any) => !remove.has(v));
  }
  if (value && typeof value === "object" && (value as any).__op === "increment") {
    return (Number(old) || 0) + (value as any).amount;
  }
  if (value && typeof value === "object" && (value as any).__op === "fieldDelete") {
    return DELETE_FIELD;
  }
  return value;
}

/** Firestore update/merge-set semantics: listed fields change, siblings survive. */
function applyMerge(old: Doc | undefined, data: Doc): Doc {
  const out: Doc = { ...(old || {}) };
  for (const [k, v] of Object.entries(data)) {
    const resolved = resolveSentinel(out[k], v);
    if (resolved === DELETE_FIELD) delete out[k];
    else out[k] = resolved;
  }
  return out;
}

type Write = { kind: "create" | "set" | "update"; path: string; data: Doc; merge?: boolean };

function applyWrite(write: Write) {
  const old = state.docs.get(write.path);
  if (write.kind === "update" || (write.kind === "set" && write.merge)) {
    state.docs.set(write.path, applyMerge(old, write.data));
  } else {
    state.docs.set(write.path, write.data);
  }
}

function createDb() {
  return {
    collection(name: string) {
      return {
        // Equality-only query stand-in: enough for resolveSosAtomically's
        // in-transaction `where("sosId", "==", sosId)` mission sweep.
        where(field: string, op: string, value: any) {
          return { __query: { name, field, op, value } };
        },
        doc(id: string) {
          const path = `${name}/${id}`;
          return {
            id,
            path,
            get: async () => snapshot(path),
            // Direct (non-tx) writes — exercised by fs.ts docSet/docMergeSet/docUpdate.
            set: async (data: Doc, opts?: { merge?: boolean }) => applyWrite({ kind: "set", path, data, merge: Boolean(opts?.merge) }),
            update: async (data: Doc) => applyWrite({ kind: "update", path, data }),
            delete: async () => {
              state.docs.delete(path);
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
      const writes: Write[] = [];
      const tx = {
        get: async (ref: any) => {
          if (writes.length > 0) throw new Error("Firestore transactions require all reads before writes");
          if (ref && ref.__query) {
            const q = ref.__query as { name: string; field: string; value: any };
            const prefix = `${q.name}/`;
            const docs = [...state.docs.entries()]
              .filter(([path, data]) => path.startsWith(prefix) && data && data[q.field] === q.value)
              .map(([path, data]) => ({ id: path.slice(prefix.length), ref: { path }, data: () => data }));
            return { empty: docs.length === 0, docs, forEach: (cb: (d: any) => void) => docs.forEach(cb) };
          }
          return snapshot(ref.path);
        },
        create: (ref: { path: string }, data: Doc) => writes.push({ kind: "create", path: ref.path, data }),
        set: (ref: { path: string }, data: Doc, opts?: { merge?: boolean }) =>
          writes.push({ kind: "set", path: ref.path, data, merge: Boolean(opts?.merge) }),
        update: (ref: { path: string }, data: Doc) => writes.push({ kind: "update", path: ref.path, data }),
      };
      try {
        if (state.failNextTransaction) {
          state.failNextTransaction = false;
          throw new Error("simulated transaction failure before commit");
        }
        const result = await callback(tx);
        for (const write of writes) applyWrite(write);
        return result;
      } finally {
        release();
      }
    },
  };
}

const {
  createDocIfAbsent,
  appendRosterPostAtomic,
  approveVolunteerAtomically,
  createVolunteerRegistrationAtomically,
  joinTeamAtomically,
} = await import("../server/atomic.js");
const { docMergeSet, docSet, docGet, appendSosDispatch, resolveSosAtomically, docDeleteFields, bindBadgeDeviceAtomic, updateUserAtomic, removeTeamMemberAtomically } = await import("../server/fs.js");
const { clearTeamMissionAtomically, setPrincipalBlocked, recordPendingPrincipalBlock } = await import("../server/atomic.js");

const post = (id: string) => ({ id, labelAr: id, personnel: [] });
const registration = (id: string) => ({ id, status: "pending", wilaya: "Bordj Bou Arreridj", createdAt: "2026-08-24T00:00:00.000Z" });
const uniquenessKeys = { phoneHash: "phone-hash", emailHash: "email-hash", fullNameHash: "name-hash" };

describe("atomic persistence helpers", () => {
  it("allows only one concurrent device to bind a badge", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("badgeCodes/VOL-BIND", {
      code: "VOL-BIND",
      isActive: true,
      ownerName: "Responder",
      type: "volunteer",
    });

    const results = await Promise.all([
      bindBadgeDeviceAtomic("VOL-BIND", "device-a", "2026-11-20T00:00:00.000Z"),
      bindBadgeDeviceAtomic("VOL-BIND", "device-b", "2026-11-20T00:00:00.000Z"),
    ]);

    expect(results.sort()).toEqual(["bound", "conflict"]);
    expect(["device-a", "device-b"]).toContain(state.docs.get("badgeCodes/VOL-BIND")?.boundDeviceId);
  });

  it("Fix 4d: updateUserAtomic authorizes against the transaction-time snapshot", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("users/agent-1", { agentId: "agent-1", role: "agent", unitId: "unit-dz16", isActive: true });

    // The commander's guard records every snapshot it is shown. If the
    // guard ran against a pre-transaction snapshot it would see "agent"
    // and allow the write; inside the transaction it must see the
    // promotion committed by the concurrent call.
    const seenRoles: string[] = [];
    const commanderGuard = (target: any) => {
      seenRoles.push(target.role);
      return target.role !== "agent" ? { status: 403, error: "Commanders can only manage agent accounts" } : null;
    };

    const [promoted, reset] = await Promise.all([
      updateUserAtomic("agent-1", { role: "commander" }, () => null),
      updateUserAtomic("agent-1", { passwordHash: "new-hash" }, commanderGuard),
    ]);

    expect(promoted.outcome).toBe("updated");
    expect(reset.outcome).toBe("forbidden");
    expect(seenRoles).toContain("commander");
    expect(state.docs.get("users/agent-1")).toEqual({ agentId: "agent-1", role: "commander", unitId: "unit-dz16", isActive: true });
  });

  it("Fix 4d: updateUserAtomic returns before/user and applies the update", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("users/agent-1", { agentId: "agent-1", name: "Agent One", role: "agent", unitId: "unit-dz16" });

    const result = await updateUserAtomic("agent-1", { name: "Renamed" }, () => null);
    if (result.outcome !== "updated") throw new Error(`expected updated, got ${result.outcome}`);
    expect(result.before.name).toBe("Agent One");
    expect(result.user.name).toBe("Renamed");
    expect(result.user.role).toBe("agent");
    expect(state.docs.get("users/agent-1")?.name).toBe("Renamed");
  });

  it("Fix 4d: updateUserAtomic reports not-found for a missing user", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const result = await updateUserAtomic("ghost", { name: "Nobody" }, () => null);
    expect(result.outcome).toBe("not-found");
  });

  it("allows only one concurrent create for a unique document", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const [first, second] = await Promise.all([
      createDocIfAbsent("users", "agent-atomic", { agentId: "agent-atomic" }),
      createDocIfAbsent("users", "agent-atomic", { agentId: "agent-atomic" }),
    ]);
    expect([first, second].sort()).toEqual(["created", "exists"]);
    expect(state.docs.get("users/agent-atomic")).toEqual({ agentId: "agent-atomic" });
  });

  it("preserves both concurrent roster appends instead of losing the last writer", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const first = appendRosterPostAtomic("units/unit-dz16/rosterDays", "2026-08-24", "unit-dz16", post("post-a"), 50);
    const second = appendRosterPostAtomic("units/unit-dz16/rosterDays", "2026-08-24", "unit-dz16", post("post-b"), 50);
    const results = await Promise.all([first, second]);
    expect(results).toEqual(["created", "created"]);
    expect(state.docs.get("units/unit-dz16/rosterDays/2026-08-24")?.posts.map((p: any) => p.id)).toEqual(["post-a", "post-b"]);
  });

  it("does not allow a concurrent roster append to exceed the post limit", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("units/unit-dz16/rosterDays/2026-08-24", { unitId: "unit-dz16", date: "2026-08-24", posts: [post("last-slot")] });
    const [first, second] = await Promise.all([
      appendRosterPostAtomic("units/unit-dz16/rosterDays", "2026-08-24", "unit-dz16", post("post-a"), 2),
      appendRosterPostAtomic("units/unit-dz16/rosterDays", "2026-08-24", "unit-dz16", post("post-b"), 2),
    ]);
    expect([first, second].filter((x) => x === "created")).toHaveLength(1);
    expect([first, second].filter((x) => x === "limit")).toHaveLength(1);
  });

  it("atomically creates only one registration for concurrent identical uniqueness keys", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const [first, second] = await Promise.all([
      createVolunteerRegistrationAtomically(registration("reg-a"), uniquenessKeys),
      createVolunteerRegistrationAtomically(registration("reg-b"), uniquenessKeys),
    ]);
    expect([first, second].sort()).toEqual(["created", "duplicate-phone"]);
    expect(state.docs.has("volunteerRegistrations/reg-a")).not.toBe(state.docs.has("volunteerRegistrations/reg-b"));
    expect(state.docs.get("volunteerRegistrationUniqueness/phone-phone-hash")).toMatchObject({ registrationId: expect.any(String), kind: "phone" });
  });

  it("releases uniqueness after a rejected registration", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("volunteerRegistrationUniqueness/phone-phone-hash", { registrationId: "reg-rejected", kind: "phone" });
    state.docs.set("volunteerRegistrationUniqueness/email-email-hash", { registrationId: "reg-rejected", kind: "email" });
    state.docs.set("volunteerRegistrationUniqueness/name-name-hash:Bordj Bou Arreridj", { registrationId: "reg-rejected", kind: "name" });
    state.docs.set("volunteerRegistrations/reg-rejected", { ...registration("reg-rejected"), status: "rejected" });
    const result = await createVolunteerRegistrationAtomically(registration("reg-new"), uniquenessKeys);
    expect(result).toBe("created");
    expect(state.docs.get("volunteerRegistrationUniqueness/phone-phone-hash")?.registrationId).toBe("reg-new");
    expect(state.docs.get("volunteerRegistrationUniqueness/email-email-hash")?.registrationId).toBe("reg-new");
    expect(state.docs.get("volunteerRegistrationUniqueness/name-name-hash:Bordj Bou Arreridj")?.registrationId).toBe("reg-new");
  });

  it("allows the same name and wilaya after the 30-day window expires", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    const oldCreatedAt = "2026-07-01T00:00:00.000Z";
    state.docs.set("volunteerRegistrationUniqueness/phone-old-phone", { registrationId: "reg-old-phone", kind: "phone", createdAt: oldCreatedAt });
    state.docs.set("volunteerRegistrationUniqueness/name-name-hash:Bordj Bou Arreridj", {
      registrationId: "reg-old-name",
      kind: "name",
      createdAt: oldCreatedAt,
      expiresAt: Date.now() - 1,
    });
    state.docs.set("volunteerRegistrations/reg-old-phone", { id: "reg-old-phone", status: "pending" });
    state.docs.set("volunteerRegistrations/reg-old-name", { id: "reg-old-name", status: "pending", createdAt: oldCreatedAt, wilaya: "Bordj Bou Arreridj" });
    const result = await createVolunteerRegistrationAtomically(
      registration("reg-new-window"),
      { phoneHash: "new-phone", fullNameHash: "name-hash" },
    );
    expect(result).toBe("created");
  });

  it("atomically approves a volunteer with its badge", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("volunteerRegistrations/reg-atomic", { id: "reg-atomic", status: "pending" });
    const result = await approveVolunteerAtomically(
      "reg-atomic",
      { status: "approved", assignedCode: "VOLATOMIC" },
      "VOLATOMIC",
      { code: "VOLATOMIC", isActive: true },
    );
    expect(result).toBe("updated");
    expect(state.docs.get("volunteerRegistrations/reg-atomic")).toMatchObject({ status: "approved", assignedCode: "VOLATOMIC" });
    expect(state.docs.get("badgeCodes/VOLATOMIC")).toMatchObject({ code: "VOLATOMIC", isActive: true });
  });

  it("leaves the registration unchanged when the badge code wins a concurrent race", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("volunteerRegistrations/reg-a", { id: "reg-a", status: "pending" });
    state.docs.set("volunteerRegistrations/reg-b", { id: "reg-b", status: "pending" });
    const [first, second] = await Promise.all([
      approveVolunteerAtomically("reg-a", { status: "approved", assignedCode: "RACE01" }, "RACE01", { code: "RACE01" }),
      approveVolunteerAtomically("reg-b", { status: "approved", assignedCode: "RACE01" }, "RACE01", { code: "RACE01" }),
    ]);
    expect([first, second].sort()).toEqual(["badge-exists", "updated"]);
    const approved = [state.docs.get("volunteerRegistrations/reg-a"), state.docs.get("volunteerRegistrations/reg-b")].filter((r) => r?.status === "approved");
    expect(approved).toHaveLength(1);
  });
});

describe("ARC-R1 — merge snapshots never destroy sibling fields", () => {
  it("docMergeSet touches only the listed fields and preserves join-time authority fields", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamMembers/tm-r1", {
      memberId: "tm-r1",
      teamId: "team-a1",
      principal: "principal-xyz",
      joinedAt: 111,
      rejoinCount: 2,
      active: true,
    });
    await docMergeSet("teamMembers", "tm-r1", {
      memberId: "tm-r1",
      teamId: "team-a1",
      name: "عضو",
      lastKnownLat: 36.7,
      lastKnownLng: 5.0,
      lastSeenAt: 999,
    });
    expect(state.docs.get("teamMembers/tm-r1")).toEqual({
      memberId: "tm-r1",
      teamId: "team-a1",
      name: "عضو",
      principal: "principal-xyz",
      joinedAt: 111,
      rejoinCount: 2,
      active: true,
      lastKnownLat: 36.7,
      lastKnownLng: 5.0,
      lastSeenAt: 999,
    });
  });

  it("docSet stays a full replacement — the resurrect-by-snapshot shape, pinned deliberately", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamMembers/tm-r2", { memberId: "tm-r2", principal: "p", active: false });
    await docSet("teamMembers", "tm-r2", { memberId: "tm-r2", lastKnownLat: 1, lastSeenAt: 2 });
    expect(state.docs.get("teamMembers/tm-r2")).toEqual({ memberId: "tm-r2", lastKnownLat: 1, lastSeenAt: 2 });
  });
});

describe("ARC-R4 — dispatch idempotency under same-team/same-SOS re-entry", () => {
  const sosRow = (tag: string) => ({
    teamId: "team-r4",
    type: "volunteers",
    teamNameAr: "فريق",
    teamNameFr: "T",
    status: "en_route",
    notes: tag,
    dispatchedAt: Date.now(),
  });

  function seed(kind: "en_route" | "on_scene" | "cleared" | "other-sos") {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teams/team-r4", { teamId: "team-r4", active: true });
    state.docs.set("trappedSos/sos-r4", { id: "sos-r4", status: "active", dispatchedTeams: [sosRow("first")] });
    state.docs.set("teamMissions/team-r4", {
      teamId: "team-r4",
      sosId: kind === "other-sos" ? "sos-OTHER" : "sos-r4",
      phase: kind === "other-sos" ? "en_route" : kind,
      since: 1000,
    });
  }

  it("reports a same-SOS re-dispatch as already_dispatched WITHOUT duplicating rows or regressing on_scene", async () => {
    seed("on_scene");
    const result = await appendSosDispatch("sos-r4", sosRow("second"), "team-r4");
    expect(result).toBe("already_dispatched");
    const mission = state.docs.get("teamMissions/team-r4")!;
    expect(mission.phase).toBe("on_scene");
    expect(mission.since).toBe(1000);
    expect(state.docs.get("trappedSos/sos-r4")!.dispatchedTeams).toHaveLength(1);
  });

  it("keeps en_route en_route with a single dispatch row under an operator double-click", async () => {
    seed("en_route");
    const result = await appendSosDispatch("sos-r4", sosRow("second"), "team-r4");
    expect(result).toBe("already_dispatched");
    const mission = state.docs.get("teamMissions/team-r4")!;
    expect(mission.phase).toBe("en_route");
    expect(mission.since).toBe(1000);
    expect(state.docs.get("trappedSos/sos-r4")!.dispatchedTeams).toHaveLength(1);
  });

  it("still refuses a DIFFERENT sos with team_busy while the mission is active", async () => {
    seed("other-sos");
    const result = await appendSosDispatch("sos-r4", sosRow("second"), "team-r4");
    expect(result).toBe("team_busy");
    expect(state.docs.get("trappedSos/sos-r4")!.dispatchedTeams).toHaveLength(1);
  });

  it("allows a genuine re-dispatch after the mission was cleared (fresh en_route + since)", async () => {
    seed("cleared");
    const result = await appendSosDispatch("sos-r4", sosRow("second"), "team-r4");
    expect(result).toBe("ok");
    const mission = state.docs.get("teamMissions/team-r4")!;
    expect(mission.phase).toBe("en_route");
    expect(mission.since).toBeGreaterThan(1000);
    expect(state.docs.get("trappedSos/sos-r4")!.dispatchedTeams).toHaveLength(2);
  });
});

describe("Team join transaction — real-logic coverage (ARC-T1 first slice)", () => {
  it("resolves two devices racing the LAST code use to exactly one winner", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamJoinCodes/RACECOD1", {
      code: "RACECOD1",
      teamId: "team-race",
      expiresAt: Date.now() + 3_600_000,
      maxUses: 1,
      uses: 0,
      revoked: false,
    });
    state.docs.set("teams/team-race", { teamId: "team-race", active: true });
    const [a, b] = await Promise.all([
      joinTeamAtomically("RACECOD1", "tm-aaaaaaaaaaaaaaaa", { memberId: "tm-aaaaaaaaaaaaaaaa", teamId: "team-race", name: "أ", principal: "p-a" }),
      joinTeamAtomically("RACECOD1", "tm-bbbbbbbbbbbbbbbb", { memberId: "tm-bbbbbbbbbbbbbbbb", teamId: "team-race", name: "ب", principal: "p-b" }),
    ]);
    expect([a.status, b.status].sort()).toEqual(["code-exhausted", "joined"]);
    expect(state.docs.get("teamJoinCodes/RACECOD1")!.uses).toBe(1);
  });

  it("rejoin preserves the original joinedAt and reactivates (merge upsert)", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamJoinCodes/REJOINC1", {
      code: "REJOINC1",
      teamId: "team-rj",
      expiresAt: Date.now() + 3_600_000,
      maxUses: 10,
      uses: 0,
      revoked: false,
    });
    state.docs.set("teams/team-rj", { teamId: "team-rj", active: true });
    state.docs.set("teamMembers/tm-rejoin00000001", {
      memberId: "tm-rejoin00000001",
      teamId: "team-rj",
      principal: "p",
      joinedAt: 555,
      active: false,
      tokenGen: 4, // removed once under B1: the generation bump is on the doc
    });
    const r = await joinTeamAtomically("REJOINC1", "tm-rejoin00000001", { memberId: "tm-rejoin00000001", teamId: "team-rj", name: "ن", principal: "p" });
    expect(r.status).toBe("joined");
    const member = state.docs.get("teamMembers/tm-rejoin00000001")!;
    expect(member.joinedAt).toBe(555);
    expect(member.active).toBe(true);
    expect(member.rejoinCount).toBe(1);
    // B1: the rejoin PRESERVES the bumped generation (else reactivation would
    // undo the removal's revocation) and returns it for the fresh token mint.
    expect(member.tokenGen).toBe(4);
    expect((r as any).tokenGen).toBe(4);
  });

  it("Phase C rejoin-budget: an ACTIVE member's refresh rejoin does NOT burn a code use", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamJoinCodes/REFRESH1", {
      code: "REFRESH1", teamId: "team-rf", expiresAt: Date.now() + 3_600_000,
      maxUses: 12, uses: 7, revoked: false,
    });
    state.docs.set("teams/team-rf", { teamId: "team-rf", active: true });
    state.docs.set("teamMembers/tm-refresh00000001", {
      memberId: "tm-refresh00000001", teamId: "team-rf", principal: "p", active: true,
    });
    const r = await joinTeamAtomically("REFRESH1", "tm-refresh00000001", { memberId: "tm-refresh00000001", teamId: "team-rf", name: "ن", principal: "p" });
    expect(r.status).toBe("joined");
    // The budget is untouched — a refresh is not a use.
    expect(state.docs.get("teamJoinCodes/REFRESH1")!.uses).toBe(7);
    // The join itself still happened (rejoinCount bumps, lastUsedAt stamps).
    expect(state.docs.get("teamMembers/tm-refresh00000001")!.rejoinCount).toBe(1);
    expect(state.docs.get("teamJoinCodes/REFRESH1")!.lastUsedAt).toBeGreaterThan(0);
  });

  it("Phase C rejoin-budget: an EXHAUSTED code still admits an active member's refresh", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamJoinCodes/EXHAUST1", {
      code: "EXHAUST1", teamId: "team-ex", expiresAt: Date.now() + 3_600_000,
      maxUses: 12, uses: 12, revoked: false,
    });
    state.docs.set("teams/team-ex", { teamId: "team-ex", active: true });
    state.docs.set("teamMembers/tm-exhaust00000001", {
      memberId: "tm-exhaust00000001", teamId: "team-ex", principal: "p", active: true,
    });
    const r = await joinTeamAtomically("EXHAUST1", "tm-exhaust00000001", { memberId: "tm-exhaust00000001", teamId: "team-ex", name: "ن", principal: "p" });
    // The refresh path bypasses the budget gate entirely.
    expect(r.status).toBe("joined");
    expect(state.docs.get("teamJoinCodes/EXHAUST1")!.uses).toBe(12);
    // …while a genuinely NEW member on the same exhausted code still fails.
    const r2 = await joinTeamAtomically("EXHAUST1", "tm-exhaust00000002", { memberId: "tm-exhaust00000002", teamId: "team-ex", name: "ب", principal: "p2" });
    expect(r2.status).toBe("code-exhausted");
  });

  it("Phase C rejoin-budget: a re-admission after removal (active:false) DOES burn a use", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamJoinCodes/READD1", {
      code: "READD1", teamId: "team-ra", expiresAt: Date.now() + 3_600_000,
      maxUses: 12, uses: 3, revoked: false,
    });
    state.docs.set("teams/team-ra", { teamId: "team-ra", active: true });
    state.docs.set("teamMembers/tm-readmit00000001", {
      memberId: "tm-readmit00000001", teamId: "team-ra", principal: "p", active: false,
    });
    const r = await joinTeamAtomically("READD1", "tm-readmit00000001", { memberId: "tm-readmit00000001", teamId: "team-ra", name: "ن", principal: "p" });
    expect(r.status).toBe("joined");
    // Re-admission is a genuine capability consumption — the counter moves.
    expect(state.docs.get("teamJoinCodes/READD1")!.uses).toBe(4);
  });

  it("B2: rejects a principal the dispatcher explicitly blocked (inside the tx)", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamJoinCodes/BLOCKCOD1", {
      code: "BLOCKCOD1",
      teamId: "team-bl",
      expiresAt: Date.now() + 3_600_000,
      maxUses: 10,
      uses: 0,
      revoked: false,
    });
    state.docs.set("teams/team-bl", { teamId: "team-bl", active: true, blockedPrincipals: ["lost-device-principal"] });
    const r = await joinTeamAtomically("BLOCKCOD1", "tm-bl00000000000001", { memberId: "tm-bl00000000000001", teamId: "team-bl", name: "م", principal: "lost-device-principal" });
    expect(r.status).toBe("principal-blocked");
    // The code budget is untouched by the rejection — blocking is not a use.
    expect(state.docs.get("teamJoinCodes/BLOCKCOD1")!.uses).toBe(0);
    expect(state.docs.has("teamMembers/tm-bl00000000000001")).toBe(false);
    // An unblocked principal on the SAME code joins normally.
    const ok = await joinTeamAtomically("BLOCKCOD1", "tm-bl00000000000002", { memberId: "tm-bl00000000000002", teamId: "team-bl", name: "م2", principal: "good-device-principal" });
    expect(ok.status).toBe("joined");
  });

  it("rejects a revoked code and never touches the budget", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamJoinCodes/REVOKED1", {
      code: "REVOKED1",
      teamId: "team-rv",
      expiresAt: Date.now() + 3_600_000,
      maxUses: 5,
      uses: 0,
      revoked: true,
    });
    state.docs.set("teams/team-rv", { teamId: "team-rv", active: true });
    const r = await joinTeamAtomically("REVOKED1", "tm-rv0000000000001", { memberId: "tm-rv0000000000001", teamId: "team-rv", name: "خ", principal: "p" });
    expect(r.status).toBe("code-invalid");
    expect(state.docs.get("teamJoinCodes/REVOKED1")!.uses).toBe(0);
    expect(state.docs.has("teamMembers/tm-rv0000000000001")).toBe(false);
  });
});

describe("B4 — resolveSosAtomically: resolve + mission clear in ONE transaction", () => {
  function seedResolve() {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("trappedSos/sos-b4", { id: "sos-b4", status: "active", name: "مختبر" });
    state.docs.set("teamMissions/team-b4a", { teamId: "team-b4a", sosId: "sos-b4", phase: "on_scene", since: 1 });
    state.docs.set("teamMissions/team-b4b", { teamId: "team-b4b", sosId: "sos-b4", phase: "en_route", since: 2 });
    state.docs.set("teamMissions/team-other", { teamId: "team-other", sosId: "sos-OTHER", phase: "en_route", since: 3 });
  }

  it("resolves the SOS and clears ONLY its missions, returning the count", async () => {
    seedResolve();
    const r = await resolveSosAtomically("sos-b4");
    expect(r).toEqual({ status: "resolved", missionsCleared: 2 });
    expect(state.docs.get("trappedSos/sos-b4")!.status).toBe("resolved");
    expect(state.docs.get("teamMissions/team-b4a")!.phase).toBe("cleared");
    expect(state.docs.get("teamMissions/team-b4b")!.phase).toBe("cleared");
    // A mission on a DIFFERENT SOS is untouched.
    expect(state.docs.get("teamMissions/team-other")!.phase).toBe("en_route");
  });

  it("reports missing for an unknown SOS and clears nothing", async () => {
    seedResolve();
    const r = await resolveSosAtomically("sos-gone");
    expect(r).toEqual({ status: "missing" });
    expect(state.docs.get("teamMissions/team-b4a")!.phase).toBe("on_scene");
  });

  it("closing the dispatch race: a mission committed by a concurrent dispatch tx BEFORE the resolve tx runs is still cleared", async () => {
    // This is the orphaned-mission scenario from the critique: resolve used to
    // be docUpdate + a separate non-transactional sweep that could miss a
    // dispatch committing in between. Both are transactions on the same queue
    // now — dispatch first, resolve second reads the fresh mission and clears it.
    seedResolve();
    state.docs.set("teams/team-b4c", { teamId: "team-b4c", active: true });
    const dispatch = appendSosDispatch("sos-b4", { teamId: "team-b4c", teamNameAr: "ج", teamNameFr: "C", type: "volunteers", dispatchedAt: new Date().toISOString(), status: "en_route", notes: "" }, "team-b4c");
    const resolve = resolveSosAtomically("sos-b4");
    const [dispatchResult] = await Promise.all([dispatch, resolve]);
    expect(state.docs.get("trappedSos/sos-b4")!.status).toBe("resolved");
    expect(state.docs.get("teamMissions/team-b4a")!.phase).toBe("cleared");
    expect(state.docs.get("teamMissions/team-b4b")!.phase).toBe("cleared");
    // The INVARIANT (whichever tx wins the queue): no ACTIVE mission ever
    // points at a resolved SOS. Dispatch-first → its mission is cleared;
    // resolve-first → the dispatch is rejected as "resolved" (409 upstream).
    const late = state.docs.get("teamMissions/team-b4c");
    if (late) expect(late.phase).toBe("cleared");
    else expect(dispatchResult).toBe("resolved");
  });

  function seedResolveFs3() {
    // Fresh mission ids: the module-level docCache persists across tests in
    // this file, so reusing team-b4a risks a leaked cache entry (prep §6.5).
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("trappedSos/sos-fs3", { id: "sos-fs3", status: "active", name: "مختبر" });
    state.docs.set("teamMissions/team-fs3a", { teamId: "team-fs3a", sosId: "sos-fs3", phase: "en_route", since: 1 });
    state.docs.set("teamMissions/team-fs3b", { teamId: "team-fs3b", sosId: "sos-fs3", phase: "on_scene", since: 2 });
    state.docs.set("teamMissions/team-fs3other", { teamId: "team-fs3other", sosId: "sos-OTHER", phase: "en_route", since: 3 });
  }

  it("Fix 44 (FS-3): a resolve invalidates the cleared missions' doc cache", async () => {
    seedResolveFs3();
    // Prime the 60 s doc cache with the pre-resolve phase.
    expect((await docGet("teamMissions", "team-fs3a"))?.phase).toBe("en_route");
    const r = await resolveSosAtomically("sos-fs3");
    expect(r).toEqual({ status: "resolved", missionsCleared: 2 });
    // The write landed in the store — and the READ is fresh too, not the
    // cached en_route copy (fail-without-fix: old code returns en_route).
    expect(state.docs.get("teamMissions/team-fs3a")!.phase).toBe("cleared");
    expect((await docGet("teamMissions", "team-fs3a"))?.phase).toBe("cleared");
    expect((await docGet("teamMissions", "team-fs3b"))?.phase).toBe("cleared");
  });

  it("Fix 44 (FS-3): a mission on another SOS keeps its cached copy (precision control)", async () => {
    seedResolveFs3();
    expect((await docGet("teamMissions", "team-fs3other"))?.phase).toBe("en_route");
    await resolveSosAtomically("sos-fs3");
    // Per-doc invalidation only — the unrelated mission's cached copy is untouched.
    expect((await docGet("teamMissions", "team-fs3other"))?.phase).toBe("en_route");
    expect(state.docs.get("teamMissions/team-fs3other")!.phase).toBe("en_route");
  });
});

describe("B3 — clearTeamMissionAtomically: the stuck-mission lever", () => {
  it("clears an active mission and records clearedBy:admin", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamMissions/team-stuck", { teamId: "team-stuck", sosId: "sos-x", phase: "on_scene", since: 9 });
    const r = await clearTeamMissionAtomically("team-stuck");
    expect(r.status).toBe("cleared");
    const mission = state.docs.get("teamMissions/team-stuck")!;
    expect(mission.phase).toBe("cleared");
    expect(mission.clearedBy).toBe("admin");
  });

  it("refuses to double-clear and reports no-active-mission", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamMissions/team-stuck", { teamId: "team-stuck", sosId: "sos-x", phase: "cleared", since: 9 });
    const r = await clearTeamMissionAtomically("team-stuck");
    expect(r.status).toBe("no-active-mission");
  });
});

describe("B2 — setPrincipalBlocked: the device blocklist lever", () => {
  it("blocks, is idempotent, unblocks, and reports a missing team", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teams/team-bp", { teamId: "team-bp", active: true, pendingPrincipalBlocks: ["keep"] });

    expect(await recordPendingPrincipalBlock("team-bp", "dev-1")).toBe("recorded");
    expect(state.docs.get("teams/team-bp")!.pendingPrincipalBlocks).toEqual(["keep", "dev-1"]);

    expect(await setPrincipalBlocked("team-bp", "dev-1", true)).toBe("blocked");
    expect(state.docs.get("teams/team-bp")!.blockedPrincipals).toEqual(["dev-1"]);
    expect(state.docs.get("teams/team-bp")!.pendingPrincipalBlocks).toEqual(["keep"]);
    expect(await setPrincipalBlocked("team-bp", "dev-1", true)).toBe("blocked"); // idempotent, no duplicate
    expect(state.docs.get("teams/team-bp")!.blockedPrincipals).toEqual(["dev-1"]);

    expect(await setPrincipalBlocked("team-bp", "dev-2", true)).toBe("blocked");
    expect(state.docs.get("teams/team-bp")!.blockedPrincipals).toEqual(["dev-1", "dev-2"]);

    expect(await setPrincipalBlocked("team-bp", "dev-1", false)).toBe("unblocked");
    expect(state.docs.get("teams/team-bp")!.blockedPrincipals).toEqual(["dev-2"]);
    expect(await setPrincipalBlocked("team-bp", "dev-1", false)).toBe("unblocked"); // idempotent

    expect(await setPrincipalBlocked("team-gone", "dev-1", true)).toBe("missing");
  });

  it("revokes a credential minted after removal when a delayed block retry succeeds", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.failNextTransaction = false;
    const teamId = "team-gap";
    const principal = "delayed-block-device";
    const memberId = `tm-${createHash("sha256").update(`${principal}:${teamId}`).digest("hex").slice(0, 16)}`;
    state.docs.set(`teams/${teamId}`, { teamId, active: true });
    state.docs.set(`teamJoinCodes/GAPCODE1`, {
      code: "GAPCODE1", teamId, expiresAt: Date.now() + 3_600_000, maxUses: 5, uses: 0, revoked: false,
    });
    state.docs.set(`teamMembers/${memberId}`, {
      memberId, teamId, principal, name: "device", active: true, tokenGen: 0,
    });

    const removed = await removeTeamMemberAtomically(memberId, { teamId, principal });
    expect(removed).toMatchObject({ status: "removed", tokenGen: 1 });
    expect(state.docs.get(`teams/${teamId}`)?.pendingPrincipalBlocks).toEqual([principal]);
    state.failNextTransaction = true;
    expect(await setPrincipalBlocked(teamId, principal, true)).toBe("unavailable");

    const rejoined = await joinTeamAtomically("GAPCODE1", memberId, { memberId, teamId, principal, name: "device" });
    expect(rejoined).toMatchObject({ status: "joined", tokenGen: 1 });
    if (rejoined.status !== "joined") throw new Error("expected a successful rejoin");
    const gapCredential = createTeamMemberToken(memberId, teamId, rejoined.tokenGen);

    expect(await setPrincipalBlocked(teamId, principal, true)).toBe("blocked");
    expect(state.docs.get(`teamMembers/${memberId}`)?.tokenGen).toBe(2);
    expect(state.docs.get(`teams/${teamId}`)?.pendingPrincipalBlocks).toEqual([]);
    const token = verifyTeamMemberToken(gapCredential);
    expect(token).not.toBeNull();
    expect(isTokenGenerationStale(token!, state.docs.get(`teamMembers/${memberId}`)!)).toBe(true);

    expect(await setPrincipalBlocked(teamId, principal, true)).toBe("blocked");
    expect(state.docs.get(`teamMembers/${memberId}`)?.tokenGen).toBe(2);
  });
});

describe("B2 — docDeleteFields: GPS purge on removal (owner decision 4)", () => {
  it("deletes exactly the listed fields and keeps the audit shell", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamMembers/tm-purge000000001", {
      memberId: "tm-purge000000001",
      teamId: "team-p",
      principal: "p",
      joinedAt: 1,
      removedAt: 2,
      active: false,
      lastKnownLat: 36.7,
      lastKnownLng: 5.0,
      lastSeenAt: 3,
    });
    const ok = await docDeleteFields("teamMembers", "tm-purge000000001", ["lastKnownLat", "lastKnownLng", "lastSeenAt"]);
    expect(ok).toBe(true);
    expect(state.docs.get("teamMembers/tm-purge000000001")).toEqual({
      memberId: "tm-purge000000001",
      teamId: "team-p",
      principal: "p",
      joinedAt: 1,
      removedAt: 2,
      active: false,
    });
  });

  it("Fix 45b: removal purges the durable fix timestamp too (CodeRabbit Minor 4682251636)", async () => {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teamMembers/tm-purge45b", {
      memberId: "tm-purge45b",
      teamId: "team-p",
      principal: "p",
      joinedAt: 1,
      active: true,
      tokenGen: 0,
      lastKnownLat: 36.7,
      lastKnownLng: 5.0,
      lastSeenAt: 3,
      lastFixTimeMs: 2,
    });
    const r = await removeTeamMemberAtomically("tm-purge45b");
    expect(r.status).toBe("removed");
    expect(state.docs.get("teamMembers/tm-purge45b")).toEqual({
      memberId: "tm-purge45b",
      teamId: "team-p",
      principal: "p",
      joinedAt: 1,
      active: false,
      tokenGen: 1,
      removedAt: expect.any(Number),
    });
  });
});

// ========================
// PHASE 3 — the dispatch transaction stamps the mission's TARGET coordinates
// ========================
describe("Phase 3 — appendSosDispatch writes arrival-target coordinates", () => {
  function seedFresh(sos: Record<string, any>) {
    state.docs.clear();
    state.queue = Promise.resolve();
    state.docs.set("teams/team-p3", { teamId: "team-p3", active: true });
    state.docs.set("trappedSos/sos-p3", { id: "sos-p3", status: "active", ...sos });
    // no mission doc yet — a genuine first dispatch
  }

  const dispatchItem = {
    teamId: "team-p3",
    type: "volunteers",
    teamNameAr: "فريق",
    teamNameFr: "T",
    dispatchedAt: new Date().toISOString(),
    status: "en_route",
    notes: "",
  };

  it("stamps sosLat/sosLng from the SOS doc onto the mission (numeric fix)", async () => {
    seedFresh({ lat: 36.7503, lng: 5.0703 });
    const result = await appendSosDispatch("sos-p3", dispatchItem, "team-p3");
    expect(result).toBe("ok");
    const mission = state.docs.get("teamMissions/team-p3")!;
    expect(mission.phase).toBe("en_route");
    expect(mission.sosLat).toBe(36.7503);
    expect(mission.sosLng).toBe(5.0703);
  });

  it("coerces numeric-string SOS coordinates and degrades garbage to null (never NaN, never 0,0)", async () => {
    seedFresh({ lat: "36.7503", lng: "not-a-number" });
    const result = await appendSosDispatch("sos-p3", dispatchItem, "team-p3");
    expect(result).toBe("ok");
    const mission = state.docs.get("teamMissions/team-p3")!;
    expect(mission.sosLat).toBe(36.7503);
    expect(mission.sosLat).not.toBeNaN();
    expect(mission.sosLng).toBeNull();
  });
});
