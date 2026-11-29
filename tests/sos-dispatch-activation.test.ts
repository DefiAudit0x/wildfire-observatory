import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
type Ref = { path: string };
type Write = { ref: Ref; data: Row };
const state = vi.hoisted(() => ({
  docs: new Map<string, Row>(), admin: true, deactivateBeforeCommit: false,
  reads: [] as string[][],
}));

// Model Firestore's read-set conflict retry, including an activation change
// after the callback reads but before its writes can commit.
async function runTransaction<T>(callback: (tx: {
  get: (ref: Ref) => Promise<{ exists: boolean | (() => boolean); data: () => Row | undefined }>;
  update: (ref: Ref, data: Row) => void;
  set: (ref: Ref, data: Row) => void;
}) => Promise<T>): Promise<T> {
  for (;;) {
    const reads: string[] = [];
    const writes: Write[] = [];
    const result = await callback({
      get: async (ref) => {
        reads.push(ref.path);
        const data = state.docs.get(ref.path);
        return { exists: state.admin ? data !== undefined : () => data !== undefined, data: () => data };
      },
      update: (ref, data) => { writes.push({ ref, data }); },
      set: (ref, data) => { writes.push({ ref, data }); },
    });
    state.reads.push(reads);
    if (state.deactivateBeforeCommit) {
      state.deactivateBeforeCommit = false;
      state.docs.set("teams/team-1", { active: false });
      if (reads.includes("teams/team-1")) continue;
    }
    for (const { ref, data } of writes) state.docs.set(ref.path, { ...state.docs.get(ref.path), ...data });
    return result;
  }
}

vi.mock("../server/firebase.js", () => ({
  getDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) }),
    runTransaction,
  }),
  isAdminDb: () => state.admin,
}));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, name: string, id: string) => ({ path: `${name}/${id}` }),
  runTransaction: (_db: unknown, callback: Parameters<typeof runTransaction>[0]) => runTransaction(callback),
  arrayUnion: (value: unknown) => [value],
}));

import { appendSosDispatch } from "../server/fs.js";

beforeEach(() => {
  state.docs.clear();
  state.docs.set("trappedSos/sos-1", { status: "active", lat: 36.75, lng: 7.6 });
  state.docs.set("teams/team-1", { active: true });
  state.deactivateBeforeCommit = false;
  state.reads = [];
});

for (const admin of [true, false]) {
  describe(`SOS dispatch activation transaction (${admin ? "admin" : "client"})`, () => {
    beforeEach(() => { state.admin = admin; });

    it("retries a concurrent deactivation and creates no mission or dispatch", async () => {
      state.deactivateBeforeCommit = true;
      expect(await appendSosDispatch("sos-1", { teamId: "team-1" }, "team-1")).toBe("team_unavailable");
      expect(state.docs.has("teamMissions/team-1")).toBe(false);
      expect(state.docs.get("trappedSos/sos-1")).not.toHaveProperty("dispatchedTeams");
      expect(state.reads).toHaveLength(2);
      expect(state.reads.every((reads) => reads.includes("teams/team-1"))).toBe(true);
    });

    it.each([false, undefined])("refuses an inactive or missing team (%s)", async (active) => {
      if (active === undefined) state.docs.delete("teams/team-1");
      else state.docs.set("teams/team-1", { active });
      expect(await appendSosDispatch("sos-1", { teamId: "team-1" }, "team-1")).toBe("team_unavailable");
      expect(state.docs.has("teamMissions/team-1")).toBe(false);
      expect(state.docs.get("trappedSos/sos-1")).not.toHaveProperty("dispatchedTeams");
    });

    it("still dispatches an active team", async () => {
      expect(await appendSosDispatch("sos-1", { teamId: "team-1" }, "team-1")).toBe("ok");
      expect(state.docs.get("teamMissions/team-1")).toMatchObject({ phase: "en_route", sosId: "sos-1" });
      expect(state.docs.get("trappedSos/sos-1")).toHaveProperty("dispatchedTeams");
    });
  });
}
