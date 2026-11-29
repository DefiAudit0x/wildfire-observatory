import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useGeolocation } from "../src/hooks/useGeolocation";
import { fetchWithRetry } from "../src/utils/api";
vi.mock("../src/utils/api", () => ({ fetchWithRetry: vi.fn(async () => new Response("{}")) }));
let success: PositionCallback;
let failure: PositionErrorCallback;
const fix = () => ({ timestamp: Date.now(), coords: { latitude: 36.75, longitude: 5.06, accuracy: 5 } } as GeolocationPosition);
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  localStorage.setItem("observatory_heartbeat_consent", "true");
  vi.stubGlobal("navigator", { geolocation: { watchPosition: (s: PositionCallback, e: PositionErrorCallback) => { success = s; failure = e; return 1; }, clearWatch: vi.fn() } });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });
describe("round2 F017: only measured fresh fixes are shared", () => {
  it("stops heartbeats on GPS loss and resumes on a new measurement", async () => {
    const { result } = renderHook(() => useGeolocation(false));
    act(() => success(fix()));
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(fetchWithRetry).toHaveBeenCalledTimes(1);
    act(() => failure({ code: 2 } as GeolocationPositionError));
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(fetchWithRetry).toHaveBeenCalledTimes(1);
    expect(result.current.userLocation).toEqual({ lat: 36.75, lng: 5.06 });
    act(() => success(fix()));
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(fetchWithRetry).toHaveBeenCalledTimes(2);
  });
  it("CR-13a: future device time cannot extend heartbeat freshness", async () => {
    renderHook(() => useGeolocation(false));
    act(() => success({ ...fix(), timestamp: Date.now() + 59_000 }));
    await act(async () => { vi.advanceTimersByTime(60_000); });
    const sent = vi.mocked(fetchWithRetry).mock.calls.length;
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(fetchWithRetry).toHaveBeenCalledTimes(sent);
  });
  it("CR-13b: each heartbeat uses a single transport attempt", async () => {
    renderHook(() => useGeolocation(false));
    act(() => success(fix()));
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(fetchWithRetry).toHaveBeenCalledWith("/api/location/heartbeat", expect.objectContaining({ method: "POST" }), 1);
  });
  it("expires a retained fix even when the provider emits no error", async () => {
    renderHook(() => useGeolocation(false));
    act(() => success(fix()));
    await act(async () => { vi.advanceTimersByTime(60_000); });
    const sent = vi.mocked(fetchWithRetry).mock.calls.length;
    expect(sent).toBeGreaterThan(0);
    await act(async () => { vi.advanceTimersByTime(90_000); });
    expect(fetchWithRetry).toHaveBeenCalledTimes(sent);
  });
});
