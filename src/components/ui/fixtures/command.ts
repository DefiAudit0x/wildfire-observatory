import type { Report, TrappedSOS } from "../../../types";
import type { RegisteredTeam } from "../../command/registeredTeams";
import type { UserLocationData } from "../../command/StatCards";

/** Existing component-test data, shared by the Phase 8 stories and axe tests.
 * Roster: registered-teams.test.tsx TEAM_A; reports: reports-table.test.tsx
 * four; SOS/user: central-command.test.tsx sos()/user() focus controls.
 * These are test fixtures, never a production seed or authenticated session.
 */
export const commandTeams: RegisteredTeam[] = [{
  teamId: "team-a1",
  name: "Unité Béjaïa",
  nameAr: "وحدة بجاية",
  type: "protection_civile",
  baseLat: null,
  baseLng: null,
  active: true,
  blockedPrincipals: [],
  pendingPrincipalBlocks: [],
  members: [
    {
      memberId: "tm-m1",
      name: "فريق الجبل",
      joinedAt: null,
      lastSeenAt: Date.now() - 10_000,
      online: true,
      lat: 36.751,
      lng: 5.071,
      accuracy: 8,
      heading: null,
      speed: 5.5,
      batteryPct: 64,
      trail: [
        { lat: 36.75, lng: 5.07, t: Date.now() - 60_000 },
        { lat: 36.751, lng: 5.071, t: Date.now() - 10_000 },
      ],
    },
    { memberId: "tm-m2", name: "منسحب", joinedAt: null, lastSeenAt: Date.now() - 3_600_000, online: false, lat: 36.5, lng: 5.0, accuracy: null, heading: null, speed: null, batteryPct: null, trail: [] },
  ],
  activeMission: null,
}];
const report = (id: string, status: Report["status"], name: string): Report => ({
  id, lat: 36.7, lng: 5.0, locationName: name, wilaya: "عنابة",
  description: "حريق", severity: "high", status,
  timestamp: new Date().toISOString(), consensusCount: 1,
});
export const commandReports: Report[] = [
  report("R-1", "pending", "موقع قيد المراجعة"),
  report("R-2", "verified", "موقع موثق"),
  report("R-3", "rejected", "موقع مرفوض"),
  report("R-4", "resolved", "موقع محلول"),
];
export const commandSos: TrappedSOS[] = [{
  id: "sos-loc", deviceId: "dev-sos-loc", lat: 36.75, lng: 3.06,
  name: "مناداة بموقع", status: "active", timestamp: new Date().toISOString(),
}];
export const commandUsers: UserLocationData[] = [{
  deviceId: "u-old", lat: 36.75, lng: 3.06, name: "قديم", role: "member",
  lastSeen: new Date().toISOString(),
}];

/** Read-only fixture API. Unknown paths fail closed, including unlock/mutations.
 * A locked story has no password or token and cannot create a real session.
 */
export async function commandFixtureFetch(input: RequestInfo | URL, unlocked: boolean, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "X-SOS-Source": "firestore" },
  });
  const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
  if (method !== "GET") return json({}, 404);
  if (url === "/api/admin/session") return json({}, unlocked ? 200 : 401);
  if (unlocked && url === "/api/sos/full") return json(commandSos);
  if (unlocked && url === "/api/locations") return json(commandUsers);
  if (unlocked && (url === "/api/teams" || url === "/api/teams?includeInactive=1")) return json(commandTeams);
  return json({}, 404);
}
