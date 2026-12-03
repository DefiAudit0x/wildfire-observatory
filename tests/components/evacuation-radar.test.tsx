import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, waitFor, fireEvent } from "@testing-library/react";
import EvacuationRadar from "../../src/components/EvacuationRadar";
import type { Report, SatelliteHotspot } from "../../src/types";

const NOW = new Date("2026-11-23T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

function mkReport(over: Record<string, unknown> = {}): Report {
  return {
    id: "r-1",
    lat: 36.81,
    lng: 7.61,
    locationName: "بلاغ اختبار",
    wilaya: "الجزائر - عنابة (Algérie - Annaba)",
    description: "بلاغ اختبار",
    severity: "high",
    status: "pending",
    timestamp: iso(NOW.getTime()),
    consensusCount: 1,
    ...over,
  } as Report;
}

function mkSatellite(over: Record<string, unknown> = {}): SatelliteHotspot {
  return {
    id: "s-1",
    lat: 36.82,
    lng: 7.62,
    confidence: 90,
    brightness: 400,
    scanTime: iso(NOW.getTime()),
    satellite: "VIIRS",
    wilaya: "",
    ...over,
  } as SatelliteHotspot;
}

function windSuccessResponse() {
  return new Response(
    JSON.stringify({
      current: { temperature_2m: 25, wind_speed_10m: 20, wind_direction_10m: 90 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

function windFailureResponse() {
  return new Response("{}", { status: 500, headers: { "Content-Type": "application/json" } });
}

describe("EvacuationRadar wind freshness (Fix 25 — RAD-1)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("a failed refresh past the 10-minute window ages the wind out: the Live badge flips off", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        return calls === 1 ? windSuccessResponse() : windFailureResponse();
      })
    );
    render(
      <EvacuationRadar
        reports={[mkReport({})]}
        satellites={[]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    // One good fetch: the badge reads Live.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("بيانات الرياح حديثة")).toBeTruthy();
    // The 10-minute interval fires a failing refresh past the window.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000 + 1);
    });
    expect(screen.getByText("غير متاح")).toBeTruthy();
    // The spread guidance goes quiet with it — no drift heading is shown.
    expect(screen.getByText("لا توجد قراءة رياح حديثة؛ تم إيقاف مؤشر الرياح والمسح الحركي.")).toBeTruthy();
  });

  it("a failed refresh exactly at the window edge keeps the last-good wind", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        return calls === 1 ? windSuccessResponse() : windFailureResponse();
      })
    );
    render(<EvacuationRadar reports={[]} satellites={[]} userLocation={{ lat: 36.8, lng: 7.6 }} lang="ar" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("بيانات الرياح حديثة")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    });
    expect(screen.getByText("بيانات الرياح حديثة")).toBeTruthy();
    expect(screen.queryByText("غير متاح")).toBeNull();
  });
});

describe("EvacuationRadar threat freshness (Fix 25 — RAD-3)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubGlobal("fetch", vi.fn(async () => windFailureResponse()));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("a days-old report and satellite point within 30 km do not determine the closest fire", async () => {
    const stale = iso(NOW.getTime() - 2 * 24 * 60 * 60 * 1000);
    render(
      <EvacuationRadar
        reports={[mkReport({ timestamp: stale })]}
        satellites={[mkSatellite({ scanTime: stale })]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    expect(screen.getAllByText("لا توجد أهداف حديثة ضمن 30 كم").length).toBeGreaterThan(0);
    expect(screen.queryByText("بلاغ اختبار")).toBeNull();
  });

  it("a fresh report at the same coordinates does determine the closest fire", async () => {
    render(
      <EvacuationRadar
        reports={[mkReport({})]}
        satellites={[]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    expect(screen.getAllByText("بلاغ اختبار").length).toBeGreaterThan(0);
  });

  it("a report 5 minutes in the future (beyond the 2-minute skew) is excluded", async () => {
    render(
      <EvacuationRadar
        reports={[mkReport({ timestamp: iso(NOW.getTime() + 5 * 60 * 1000) })]}
        satellites={[]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    expect(screen.getAllByText("لا توجد أهداف حديثة ضمن 30 كم").length).toBeGreaterThan(0);
  });

  it("a report 1 minute in the future (within the skew) is included", async () => {
    render(
      <EvacuationRadar
        reports={[mkReport({ timestamp: iso(NOW.getTime() + 1 * 60 * 1000) })]}
        satellites={[]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    expect(screen.getAllByText("بلاغ اختبار").length).toBeGreaterThan(0);
  });
});

describe("EvacuationRadar wind expiry and clock-driven recompute (Fix 25b)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("a stalled refresh never renders, yet the wind still expires at its own boundary", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Promise<Response>((resolve) => {
            calls += 1;
            // First call succeeds; every later refresh hangs forever —
            // no render, no failure path, nothing for the parent to lean on.
            if (calls === 1) resolve(windSuccessResponse());
          })
      )
    );
    render(
      <EvacuationRadar
        reports={[mkReport({})]}
        satellites={[]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("بيانات الرياح حديثة")).toBeTruthy();
    // Past the boundary the expiry timer clears the reading on its own,
    // even though the 10-minute refresh is still hanging.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000 + 1);
    });
    expect(screen.getByText("غير متاح")).toBeTruthy();
  });

  it("the expiry timer fires one millisecond past the window, not at it", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Promise<Response>((resolve) => {
            calls += 1;
            if (calls === 1) resolve(windSuccessResponse());
          })
      )
    );
    render(
      <EvacuationRadar
        reports={[mkReport({})]}
        satellites={[]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("بيانات الرياح حديثة")).toBeTruthy();
    // At exactly the boundary the timer has not fired yet (it is
    // scheduled 1 ms past the window) — the reading is still live.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    });
    expect(screen.getByText("بيانات الرياح حديثة")).toBeTruthy();
    // One millisecond later the timer fires and the strict `>` guard
    // clears it. With the timer at exactly the window this stays live
    // until the next 60 s clock tick — the Major's mechanism.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByText("غير متاح")).toBeTruthy();
  });

  it("the wind fetch carries a timeout signal", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => windSuccessResponse());
    vi.stubGlobal("fetch", fetchMock);
    render(<EvacuationRadar reports={[]} satellites={[]} userLocation={{ lat: 36.8, lng: 7.6 }} lang="ar" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("بيانات الرياح حديثة")).toBeTruthy();
    const signal = (fetchMock.mock.calls[0]?.[1] as { signal?: unknown } | undefined)?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("blips recompute as time advances with no prop change: a report ages out at 31 minutes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => windFailureResponse()));
    render(
      <EvacuationRadar
        reports={[mkReport({})]}
        satellites={[]}
        userLocation={{ lat: 36.8, lng: 7.6 }}
        lang="ar"
      />
    );
    expect(screen.getAllByText("بلاغ اختبار").length).toBeGreaterThan(0);
    // No new props arrive — only the 60-second clock ticks. At 31 minutes
    // the report is past the 30-minute freshness window and must drop off.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31 * 60 * 1000);
    });
    expect(screen.getAllByText("لا توجد أهداف حديثة ضمن 30 كم").length).toBeGreaterThan(0);
    expect(screen.queryByText("بلاغ اختبار")).toBeNull();
  });
});

describe("EvacuationRadar blip labels (Fix 35 — RAD-2)", () => {
  // Real timers: the 60 s nowMs clock tick would recompute the memo and mask
  // the stale-label defect if fake timers were advanced; with real timers a
  // bare language rerender cannot refresh the memo. Timestamps are real-now
  // so the 30-minute freshness gate (RAD-3) passes.
  beforeEach(() => {
    vi.useRealTimers();
    vi.stubGlobal("fetch", vi.fn(async () => windSuccessResponse()));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("satellite blip label translates on rerender ar → fr", async () => {
    const now = new Date().toISOString();
    const props = {
      reports: [],
      satellites: [mkSatellite({ scanTime: now })],
      userLocation: { lat: 36.8, lng: 7.6 },
    };
    const { rerender } = render(<EvacuationRadar {...props} lang="ar" />);
    await waitFor(() => expect(screen.getAllByText("نقطة ساخنة (VIIRS)").length).toBeGreaterThan(0));
    rerender(<EvacuationRadar {...props} lang="fr" />);
    await waitFor(() => expect(screen.getAllByText("Point chaud (VIIRS)").length).toBeGreaterThan(0));
    expect(screen.queryByText("نقطة ساخنة (VIIRS)")).toBeNull();
  });

  it("nameless-report fallback label translates on rerender ar → fr", async () => {
    const now = new Date().toISOString();
    const props = {
      reports: [mkReport({ locationName: "", timestamp: now })],
      satellites: [],
      userLocation: { lat: 36.8, lng: 7.6 },
    };
    const { rerender } = render(<EvacuationRadar {...props} lang="ar" />);
    await waitFor(() => expect(screen.getAllByText("بلاغ ميداني").length).toBeGreaterThan(0));
    rerender(<EvacuationRadar {...props} lang="fr" />);
    await waitFor(() => expect(screen.getAllByText("Signalement terrain").length).toBeGreaterThan(0));
    expect(screen.queryByText("بلاغ ميداني")).toBeNull();
  });
});


describe("EvacuationRadar spatial geometry (RAD-GEO)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubGlobal("fetch", vi.fn(async () => windFailureResponse()));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("places cardinal targets consistently on the local plot and circular radar", () => {
    const tenKmInDegrees = (10 / 6371) * (180 / Math.PI);
    const targets = [
      { id: "north", lat: tenKmInDegrees, lng: 0, map: [300, 214 - (164 / 3)], radar: [200, 200 - (166 / 3)] },
      { id: "east", lat: 0, lng: tenKmInDegrees, map: [300 + (164 / 3), 214], radar: [200 + (166 / 3), 200] },
      { id: "south", lat: -tenKmInDegrees, lng: 0, map: [300, 214 + (164 / 3)], radar: [200, 200 + (166 / 3)] },
      { id: "west", lat: 0, lng: -tenKmInDegrees, map: [300 - (164 / 3), 214], radar: [200 - (166 / 3), 200] },
    ];

    const { container } = render(
      <EvacuationRadar
        reports={targets.map((target) => mkReport({
          id: target.id,
          lat: target.lat,
          lng: target.lng,
          locationName: target.id,
        }))}
        satellites={[]}
        userLocation={{ lat: 0, lng: 0 }}
        lang="ar"
      />
    );

    const mapSvg = container.querySelector('svg[aria-label="مخطط جغرافي نسبي للأهداف حول موقعك"]');
    const radarSvg = container.querySelector('svg[aria-label="رادار تكتيكي"]');
    expect(mapSvg).not.toBeNull();
    expect(radarSvg).not.toBeNull();

    const mapMarkers = Array.from(mapSvg!.querySelectorAll("circle")).filter(
      (circle) => circle.getAttribute("r") === "5"
    );
    const radarMarkers = Array.from(radarSvg!.querySelectorAll("circle")).filter(
      (circle) => circle.getAttribute("r") === "4.8"
    );

    const expectPoint = (markers: Element[], expected: number[]) => {
      const found = markers.some((marker) =>
        Math.abs(Number(marker.getAttribute("cx")) - expected[0]) < 0.25 &&
        Math.abs(Number(marker.getAttribute("cy")) - expected[1]) < 0.25
      );
      expect(found).toBe(true);
    };

    for (const target of targets) {
      expectPoint(mapMarkers, target.map);
      expectPoint(radarMarkers, target.radar);
    }
  });

  it("includes a target just inside 30 km and excludes one just outside", () => {
    const degreesForKm = (km: number) => (km / 6371) * (180 / Math.PI);
    render(
      <EvacuationRadar
        reports={[
          mkReport({ id: "inside", lat: 0, lng: degreesForKm(29.9), locationName: "داخل النطاق" }),
          mkReport({ id: "outside", lat: 0, lng: degreesForKm(30.1), locationName: "خارج النطاق" }),
        ]}
        satellites={[]}
        userLocation={{ lat: 0, lng: 0 }}
        lang="ar"
      />
    );

    expect(screen.getAllByText("داخل النطاق").length).toBeGreaterThan(0);
    expect(screen.queryByText("خارج النطاق")).toBeNull();
  });

  it("normalizes a bearing just below north to the 0/360 boundary without reversing direction", () => {
    const distanceRadians = 10 / 6371;
    const bearingRadians = (359.9 * Math.PI) / 180;
    const lat2 = Math.asin(Math.sin(0) * Math.cos(distanceRadians) +
      Math.cos(0) * Math.sin(distanceRadians) * Math.cos(bearingRadians));
    const lon2 = Math.atan2(
      Math.sin(bearingRadians) * Math.sin(distanceRadians) * Math.cos(0),
      Math.cos(distanceRadians) - Math.sin(0) * Math.sin(lat2)
    );

    render(
      <EvacuationRadar
        reports={[mkReport({
          id: "north-wrap",
          lat: (lat2 * 180) / Math.PI,
          lng: (lon2 * 180) / Math.PI,
          locationName: "شمال قريب",
        })]}
        satellites={[]}
        userLocation={{ lat: 0, lng: 0 }}
        lang="ar"
      />
    );

    expect(screen.getAllByText("360°").length).toBeGreaterThan(0);
    expect(screen.getAllByText("شمال").length).toBeGreaterThan(0);
  });

  it("clears the selected target when that target disappears from the next data set", async () => {
    const props = {
      reports: [mkReport({ id: "selected-target", locationName: "بلاغ قابل للإزالة" })],
      satellites: [],
      userLocation: { lat: 36.8, lng: 7.6 },
    };
    const { rerender } = render(<EvacuationRadar {...props} lang="ar" />);
    fireEvent.click(screen.getByRole("button", { name: /بلاغ قابل للإزالة/ }));
    expect(screen.getByRole("status").textContent).toContain("بلاغ قابل للإزالة");

    rerender(<EvacuationRadar {...props} reports={[]} lang="ar" />);
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getAllByText("لا توجد أهداف حديثة ضمن 30 كم").length).toBeGreaterThan(0);
  });
});
