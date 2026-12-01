import { commandReports } from "./command";
export { commandReports as managementReports } from "./command";

// Exact fixtures from staff-manager.test.tsx, badge-manager.test.tsx,
// safe-zones-manager.test.tsx and roster-board.test.tsx. No credentials or seeds.
export const managementSession = { authenticated: true, role: "admin", unitId: null, name: "إداري", agentId: "SESS-1" };
export const managementUnits = [{ id: "u1", code: "DZ16", nameAr: "وحدة عنابة", nameFr: "Unité Annaba", wilaya: "عنابة" }];
export const managementUsers = [
  { agentId: "AG-16", name: "وكيل 16", role: "agent", unitId: "DZ16", isActive: true },
  { agentId: "AG-23", name: "وكيل 23", role: "agent", unitId: "DZ23", isActive: true },
  { agentId: "SA-01", name: "مشرف", role: "superadmin", unitId: "DZ16", isActive: true },
];
export const managementBadges = [{ code: "VOL-001", ownerName: "مختبر", type: "volunteer", wilaya: "عنابة", maxUses: 5, expiresAt: "2030-06-01T00:00:00.000Z", usedCount: 0, isActive: true }];
export const managementAnalytics = { total: 1, active: 1, inactive: 0, expired: 0, capReached: 0, totalUsage: 0, byType: { volunteer: 1 }, byWilaya: { "عنابة": 1 }, topUsed: [] };
export const managementZones = [
  { id: "zone-a", nameAr: "مركز أ", nameFr: "Centre A", capacity: 1000, lat: 36.81, lng: 7.61, hasMedical: true, isActive: true },
  { id: "zone-b", nameAr: "مركز ب", nameFr: "Centre B", capacity: 500, lat: 36.82, lng: 7.62, hasMedical: false, isActive: false },
];
export type ManagementState = "login" | "admin" | "roster-locked" | "roster" | "roster-reader" | "staff" | "badges" | "zones" | "audit";
export async function managementFixtureFetch(input: RequestInfo | URL, state: ManagementState, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname + input.search : input.url;
  const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  // Stories cannot authenticate or perform mutations, even if a control is clicked.
  if (method !== "GET") return json({}, 403);
  const unlocked = state !== "login" && state !== "roster-locked";
  if (url === "/api/auth/session") return unlocked
    ? json({ user: state.startsWith("roster") ? { role: state === "roster-reader" ? "agent" : "commander", unitId: "DZ16", name: "Test", agentId: "t-commander" } : managementSession })
    : json({}, 401);
  if (url === "/api/admin/session") return json({}, unlocked ? 200 : 401);
  if (!unlocked) return json({}, 401);
  if (url === "/api/units") return json({ units: managementUnits });
  if (url === "/api/users") return json({ users: managementUsers });
  if (url === "/api/badges") return json(managementBadges);
  if (url === "/api/badges/analytics") return json(managementAnalytics);
  if (url === "/api/safezones/admin" || url === "/api/safezones") return json(managementZones);
  if (url === "/api/audit") return json([]);
  if (/^\/api\/reports\/[^/]+\/identity$/.test(url)) return json({});
  if (url.startsWith("/api/roster/")) return json({ unitId: "unit-dz16", date: url.split("/")[3].split("?")[0], posts: [{ id: "p1", labelAr: "منصب", status: "active", personnel: [] }], saved: true });
  if (url === "/api/reports") return json(commandReports);
  return json({}, 404);
}
