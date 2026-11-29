import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Android compilation runs in CI. These checks pin the production wiring that
// connects the pure JVM-tested policies to actual native lifecycle/transport code.
const source = (name: string) => readFileSync(resolve(process.env.ROUND2_SOURCE_ROOT || process.cwd(),
  `android/app/src/main/java/com/observatory/wildfire/${name}.kt`), "utf8");

describe("round2 native reliability wiring", () => {
  it("CR2-01: timeouts stay queued without being presented as permanent refusals", () => {
    const repository = source("AppRepository");
    const predicate = repository.match(/internal fun isTerminalQueuedReport[^\n]*\n([^\n]+)/)?.[1] ?? "";
    expect(predicate).toContain("result.status != 408");
    const drain = repository.slice(repository.indexOf("for (e in reservedR)"), repository.indexOf("for (e in reservedS)"));
    expect(drain).toMatch(/if \(result is ObservatoryApi.Result.HttpError && result.status != 408 && SendPolicy.isPermanentRejection\(result.status\)\)/);
  });
  it("CR2-02a/CR2-03: fixes and timer renders compose location and connectivity text", () => {
    const map = source("MapFragment");
    const onFix = map.slice(map.indexOf("private fun onFix"), map.indexOf("private fun updateUserMarkerRotation"));
    expect(onFix).toContain("freshLocationStatus = getString(R.string.map_status_wilaya_fmt, accText, wilayaAr)");
    expect(onFix).toContain("renderStatus(app.repository.state.value");
    const render = map.slice(map.indexOf("private fun render(snap:"), map.indexOf("private fun renderThreats"));
    expect(render).toContain("renderStatus(snap, now)");
    expect(render).toContain("hasFreshOrigin(now)");
    expect(render).toContain("getString(R.string.gps_stale_fmt");
    expect(render).toContain("getString(R.string.map_status_offline_fmt");
    expect(render).toContain('listOfNotNull(locationStatus, syncStatus).joinToString(" — ")');
  });
  it("CR2-02b: current markers keep identity and removed markers close their windows", () => {
    const map = source("MapFragment");
    const threats = map.slice(map.indexOf("private fun renderThreats"), map.indexOf("// ---------- Route alternatives"));
    expect(threats.match(/threatMarkers.getOrPut\(key\)/g)).toHaveLength(4);
    expect(threats).toContain("ProximityLogic.isFresh(h.scanTimeMs, now)");
    expect(threats).toContain("ProximityLogic.isFresh(r.timestampMs, now)");
    expect(threats).toContain("ProximityLogic.isFresh(m.tsMs, now)");
    expect(threats).toContain("for (key in threatMarkers.keys.filter { it !in currentKeys })");
    expect(threats).toContain("val marker = threatMarkers.remove(key) ?: continue");
    expect(threats).toContain("if (marker.isInfoWindowShown) marker.closeInfoWindow()");
  });
  it("CR-01: report drain retires permanent refusals while SOS still retries them", () => {
    const repository = source("AppRepository");
    const reports = repository.slice(repository.indexOf("for (e in reservedR)"), repository.indexOf("for (e in reservedS)"));
    expect(reports).toContain("if (isTerminalQueuedReport(result)) deliveredR.add(e.key)");
    expect(reports).toContain("reportQueueError = reason");
    const sos = repository.slice(repository.indexOf("for (e in reservedS)"), repository.indexOf("reportQueue.commit(now, deliveredR)"));
    expect(sos).toContain('api.post("/api/sos", e.payload).is2xx');
    expect(sos).not.toContain("isTerminalQueuedReport");
  });
  it("F013: a scoped principal cookie carries the supported same-origin write assertion", () => {
    const api = source("ObservatoryApi");
    expect(api).toMatch(/if \(cookie != null && sendsPrincipalCookie\(target\)\) \{[\s\S]*?setRequestProperty\("Origin", principalOrigin\(target\)\)/);
    expect(api).toContain('if (!sendsPrincipalCookie(target)) return null');
    expect(source("AppRepository")).toContain('api.post("/api/teams/join", joinBody, cookie)');
  });
  it("F014: accepted reports remain in the durable retry queue beyond eight outages", () => {
    expect(source("AppRepository")).toContain('reportQueue = OfflineQueue<String>(retryForever = true)');
  });
  it("F015: all shared snapshot writers compose atomically", () => {
    const repository = source("AppRepository");
    expect(repository).not.toMatch(/_state\.value\s*=/);
    expect(repository).toContain('reports = reportsR ?: current.reports');
    expect(repository).toContain('meshChat = (current.meshChat + entry)');
  });
  it("F016: native list assembly is bounded, single-version, and published only on completion", () => {
    const repository = source("AppRepository");
    expect(repository).toContain('val reportsR = fetchReportPages()');
    expect(repository).toContain('api.get("/api/reports?page=$offset$versionQuery")');
    expect(repository).toContain('reports.size + parsed.size > 5000');
    expect(repository).toContain('version != snapshot');
    expect(repository).toContain('if (page.isNull("nextOffset")) return reports');
  });
  it("F021: idle established transports remain eligible until disconnect", () => {
    const registry = source("MeshPeerRegistry");
    const candidates = registry.slice(registry.indexOf('fun connectedFreshCandidates'), registry.indexOf('fun connectedSnapshot'));
    expect(candidates).toContain('connectedPeers.contains(id)');
    expect(candidates).not.toContain('now - info.lastSeen');
    expect(registry).toMatch(/fun forget[\s\S]*?connectedPeers.remove\(endpointId\)/);
  });
  it("F023: portrait follows the screen plane and undefined heading clears the published value", () => {
    const engine = source("HeadingEngine");
    expect(engine).toContain('else -> SensorManager.AXIS_X to SensorManager.AXIS_Y');
    expect(engine).toMatch(/HeadingLogic.screenHeading\(remapped\)[\s\S]*?if \(raw == null\) \{\s*smoothed = null\s*publish\(force = true\)/);
  });
  it("F024: precise upgrades request both fine and coarse permissions", () => {
    const activity = source("NativeMainActivity");
    const ladder = activity.slice(activity.indexOf('private fun runPermissionLadder'));
    expect(ladder).toContain('this, LOCATION_PERMISSIONS.toTypedArray(), PERMISSION_REQUEST_CODE');
    expect(ladder).not.toContain('this, missingLocation.toTypedArray()');
  });
  it("F030: boundary projections outside the displayed radar range are not drawn", () => {
    expect(source("RadarView")).toMatch(/val p = RadarModel.projectInto[^\n]*\n\s*if \(!p.insideRange\) continue\s*when/);
  });
  it("F031: wind expires on a lifecycle-owned tick without another GPS fix", () => {
    const map = source("MapFragment");
    expect(map).toMatch(/repeatOnLifecycle\(Lifecycle.State.STARTED\)[\s\S]*?delay\(30_000L\)\s*render\(app.repository.state.value\)/);
    expect(map).toContain('RadarV2.weatherFresh(snap.weatherFetchedAtMs, now)');
    expect(map).toContain('drawCone(mv, currentWeather)');
    expect(map).toContain('updateWindChip(currentWeather)');
  });
  it("F032: no-fix confirmation accurately describes a coordinate-free SOS", () => {
    const xml = readFileSync(resolve(process.env.ROUND2_SOURCE_ROOT || process.cwd(), 'android/app/src/main/res/values/strings.xml'), 'utf8');
    const warning = xml.match(/name="sos_no_fix_message">([^<]+)/)?.[1];
    expect(warning).toContain('بدون إحداثيات');
    expect(warning).not.toContain('إحداثيات افتراضية');
  });
});
