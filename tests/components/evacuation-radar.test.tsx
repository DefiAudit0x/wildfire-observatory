import { StrictMode } from "react";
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
      current: { time: new Date().toISOString(), temperature_2m: 25, wind_speed_10m: 20, wind_direction_10m: 90 },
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
    expect(screen.getAllByText("لا توجد أهداف تستوفي معايير العرض").length).toBeGreaterThan(0);
    expect(screen.queryByText("بلاغ اختبار")).toBeNull();
  });

  it("a fresh nearby report does determine the closest fire", async () => {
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
    expect(screen.getAllByText("لا توجد أهداف تستوفي معايير العرض").length).toBeGreaterThan(0);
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
    expect(screen.getAllByText("لا توجد أهداف تستوفي معايير العرض").length).toBeGreaterThan(0);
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

    const target = screen.getByRole("button", { name: /شمال قريب/ });
    expect(target.textContent).toContain("360° · شمال");
    fireEvent.click(target);
    expect(target.getAttribute("aria-pressed")).toBe("true");
    const radar = screen.getByRole("img", { name: "رادار تكتيكي" });
    const marker = radar.querySelector('circle[r="4.8"]')!;
    expect(Number(marker.getAttribute("cx"))).toBeLessThan(200);
    expect(Number(marker.getAttribute("cx"))).toBeGreaterThan(199);
    expect(Number(marker.getAttribute("cy"))).toBeCloseTo(200 - 166 / 3, 2);
  });

  it("clears the selected target when that target disappears from the next data set", () => {
    const props = {
      reports: [mkReport({ id: "selected-target", locationName: "بلاغ قابل للإزالة" })],
      satellites: [],
      userLocation: { lat: 36.8, lng: 7.6 },
    };
    const { rerender } = render(<EvacuationRadar {...props} lang="ar" />);
    fireEvent.click(screen.getByRole("button", { name: /بلاغ قابل للإزالة/ }));
    expect(screen.getAllByRole("status").some(node => node.textContent?.includes("بلاغ قابل للإزالة"))).toBe(true);

    rerender(<EvacuationRadar {...props} reports={[]} lang="ar" />);

    expect(screen.getAllByRole("status").some(node => node.textContent?.includes("بلاغ قابل للإزالة"))).toBe(false);
    expect(screen.getAllByText("لا توجد أهداف تستوفي معايير العرض").length).toBeGreaterThan(0);
  });
});


describe("PR 223 regression coverage", () => {
  const origin = { lat: 0, lng: 0 };
  const degreesForKm = (km: number) => km / 6371 * 180 / Math.PI;
  const props = { reports: [], userLocation: origin, lang: "ar" as const };
  const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubGlobal("fetch", vi.fn(async () => windSuccessResponse()));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([0, 0.05])("keeps a source at %s km without inventing a bearing within GPS accuracy", (km) => {
    render(<EvacuationRadar {...props} locationAccuracy={100} reports={[mkReport({ lat: degreesForKm(km), lng: 0 })]} />);
    expect(screen.getByRole("button", { name: /بلاغ اختبار/ })).toHaveTextContent("السمت غير محدد");
    expect(screen.queryByTestId("opposite-reference")).toBeNull();
    for (const image of screen.getAllByRole("img")) {
      expect(image.querySelectorAll('circle[r="11"]')).toHaveLength(1);
      expect(image.querySelectorAll("title")).toHaveLength(1);
    }
  });

  it.each([0, 90, 180, 270])("uses a neutral opposite reference for a source at %s degrees", (bearing) => {
    const rad = bearing * Math.PI / 180;
    render(<EvacuationRadar {...props} reports={[mkReport({ lat: degreesForKm(10) * Math.cos(rad), lng: degreesForKm(10) * Math.sin(rad) })]} />);
    const reference = screen.getByTestId("opposite-reference");
    expect(reference).toHaveTextContent(((bearing + 180) % 360) + "°");
    expect(reference).not.toHaveTextContent("↗");
    const point = reference.querySelector("circle")!;
    const opposite = (bearing + 180) * Math.PI / 180;
    expect(Number(point.getAttribute("cx"))).toBeCloseTo(200 + 166 * 0.9 * Math.sin(opposite), 1);
    expect(Number(point.getAttribute("cy"))).toBeCloseTo(200 - 166 * 0.9 * Math.cos(opposite), 1);
  });

  it("retains wind and its refresh schedule through GPS jitter, then fetches a new rounded cell", async () => {
    const { rerender } = render(<EvacuationRadar {...props} />);
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60000); });
    rerender(<EvacuationRadar {...props} userLocation={{ lat: 0.00001, lng: 0.00001 }} />);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("بيانات الرياح حديثة")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60000); });
    expect(fetch).toHaveBeenCalledTimes(2);
    rerender(<EvacuationRadar {...props} userLocation={{ lat: 0.02, lng: 0 }} />);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(vi.mocked(fetch).mock.calls[2][0]).toContain("latitude=0.02");
  });

  it("loads fresh wind under StrictMode effect replay", async () => {
    render(<StrictMode><EvacuationRadar {...props} /></StrictMode>);
    await flush();
    expect(screen.getByText("بيانات الرياح حديثة")).toBeInTheDocument();
  });

  it("caps both plots and the list at the nearest 50, preserving the total and overflow", () => {
    render(<EvacuationRadar {...props} reports={Array.from({ length: 55 }, (_, i) => mkReport({ id: String(i), locationName: "target-" + i, lat: degreesForKm(55 - i) / 10, lng: 0 }))} />);
    expect(screen.getAllByRole("button")).toHaveLength(50);
    expect(screen.queryByRole("button", { name: /target-0 / })).toBeNull();
    expect(screen.getByRole("button", { name: /target-54 / })).toBeInTheDocument();
    expect(screen.getByText("+5 هدف آخر ضمن النطاق")).toBeInTheDocument();
    expect(screen.getByText("55 / 30 km")).toBeInTheDocument();
    for (const image of screen.getAllByRole("img")) expect(image.querySelectorAll("title")).toHaveLength(50);
  });

  it("exposes verified, pending and satellite status in accessible target names and the nearest card", () => {
    render(<EvacuationRadar {...props} reports={[
      mkReport({ id: "v", locationName: "مؤكد قريب", status: "verified", lat: degreesForKm(1), lng: 0 }),
      mkReport({ id: "p", locationName: "قيد الفحص", lat: degreesForKm(2), lng: 0 }),
    ]} satellites={[mkSatellite({ lat: degreesForKm(3), lng: 0, confidence: 71 })]} />);
    expect(screen.getByRole("button", { name: /مؤكد قريب.*مؤكد/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /قيد الفحص.*قيد التحقق/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /فضائي.*71%/ })).toBeInTheDocument();
    expect(screen.getByText("أقرب مصدر رصد").closest("section")).toHaveTextContent("مؤكد");
    fireEvent.click(screen.getByRole("button", { name: /فضائي.*71%/ }));
    expect(screen.getAllByRole("status").find(node => node.textContent?.includes("الهدف المحدد"))).toHaveTextContent("71%");
  });

  it("accepts confidence 70, excludes 69, resolved and rejected, and explains exclusions", () => {
    render(<EvacuationRadar {...props} reports={[
      mkReport({ id: "r", status: "resolved" }), mkReport({ id: "x", status: "rejected" }),
    ]} satellites={[
      mkSatellite({ id: "low", confidence: 69, lat: 0, lng: 0, satellite: "LOW" }),
      mkSatellite({ id: "edge", confidence: 70, lat: 0, lng: 0, satellite: "EDGE" }),
    ]} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /EDGE.*70%/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /LOW|بلاغ اختبار/ })).toBeNull();
    expect(screen.getByText(/مستبعدة/)).toHaveTextContent("2 / 0 / 0 / 1");
    expect(screen.getByText(/نافذة العرض 30 دقيقة/)).toHaveTextContent("≥70%");
  });

  it("describes an empty filtered set without implying an absence of observations", () => {
    render(<EvacuationRadar {...props} satellites={[mkSatellite({ confidence: 69, lat: 0, lng: 0 })]} />);
    expect(screen.getAllByText("لا توجد أهداف تستوفي معايير العرض")).toHaveLength(2);
    expect(screen.getByText(/مستبعدة/)).toHaveTextContent("0 / 0 / 0 / 1");
    expect(screen.getByText(/عدم ظهور أهداف لا يثبت/)).toBeInTheDocument();
  });

  it("includes exactly 30 km and excludes 30 km plus one millimetre", () => {
    render(<EvacuationRadar {...props} reports={[
      mkReport({ id: "edge", locationName: "exact edge", lat: degreesForKm(30), lng: 0 }),
      mkReport({ id: "outside", locationName: "outside edge", lat: degreesForKm(30.000001), lng: 0 }),
    ]} />);
    expect(screen.getByRole("button", { name: /exact edge/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /outside edge/ })).toBeNull();
  });

  it.each([null, { lat: NaN, lng: 0 }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }])("handles missing or invalid user location %j without requesting wind", async (userLocation) => {
    render(<EvacuationRadar {...props} userLocation={userLocation} />);
    await flush();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getAllByText("الموقع غير محدد").length).toBeGreaterThan(0);
    expect(screen.queryByText("لا توجد أهداف تستوفي معايير العرض")).toBeNull();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("rejects out-of-range source coordinates before trigonometry can wrap them", () => {
    render(<EvacuationRadar {...props} reports={[mkReport({ lat: 360, lng: 0 })]} satellites={[mkSatellite({ lat: 0, lng: 360 })]} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/مستبعدة/)).toHaveTextContent("0 / 2 / 0 / 0");
  });

  it("translates plot annotations and shows stale GPS accuracy in French", () => {
    render(<EvacuationRadar {...props} lang="fr" isLocationStale locationAccuracy={85} />);
    expect(screen.getByText("Projection locale · distance et relèvement")).toBeInTheDocument();
    expect(screen.getByText("Projection radiale locale · kilomètres")).toBeInTheDocument();
    expect(screen.getByText("MONITEUR TERRAIN / 01")).toBeInTheDocument();
    expect(screen.getByText(/Position ancienne/)).toHaveTextContent("GPS ±85 m");
    expect(document.body.textContent).not.toMatch(/[\u0600-\u06ff]/);
  });

  it("deduplicates each source ID while keeping report and satellite namespaces distinct", () => {
    const report = mkReport({ id: "shared", lat: 0, lng: 0 });
    const satellite = mkSatellite({ id: "shared", lat: 0, lng: 0 });
    render(<EvacuationRadar {...props} reports={[report, report]} satellites={[satellite, satellite]} />);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /بلاغ اختبار/ }));
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(1);
  });

  it.each([
    { time: "2020-01-01T00:00" }, { time: "broken" }, { time: undefined },
    { time: iso(NOW.getTime() + 120001) }, { wind_speed_10m: -1 },
    { wind_speed_10m: 501 }, { wind_direction_10m: -1 }, { wind_direction_10m: 361 },
  ])("rejects invalid or stale weather %j", async (overrides) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ current: {
      time: iso(NOW.getTime()), temperature_2m: 25, wind_speed_10m: 20, wind_direction_10m: 90, ...overrides,
    } }))));
    render(<EvacuationRadar {...props} />);
    await flush();
    expect(screen.queryByText("بيانات الرياح حديثة")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("متوقف");
  });

  it("parses provider GMT time as UTC and expires by observation age before receipt age", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => ++calls === 1 ? new Response(JSON.stringify({ current: {
      time: "2026-11-23T11:41", temperature_2m: 25, wind_speed_10m: 20, wind_direction_10m: 360,
    } })) : windFailureResponse()));
    render(<EvacuationRadar {...props} />);
    await flush();
    expect(screen.getByText("بيانات الرياح حديثة")).toBeInTheDocument();
    expect(screen.getByText(/اتجاه الرياح من الشمال/)).toBeInTheDocument();
    expect(screen.getByText(/آخر قراءة/)).toHaveTextContent("11:41");
    await act(async () => { await vi.advanceTimersByTimeAsync(60001); });
    expect(screen.queryByText("بيانات الرياح حديثة")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("متوقف");
  });

  it("draws the FROM wind indicator east-to-centre and the TO sector west, with labelled rings", async () => {
    render(<EvacuationRadar {...props} />);
    await flush();
    const radar = screen.getByRole("img", { name: "رادار تكتيكي" });
    const line = radar.querySelector('g[opacity="0.9"] line')!;
    expect(Number(line.getAttribute("x1"))).toBeCloseTo(319.52, 2);
    expect(Number(line.getAttribute("x2"))).toBeCloseTo(244.82, 2);
    expect(Number(line.getAttribute("y1"))).toBeCloseTo(200, 2);
    const sector = radar.querySelector('path[stroke-dasharray="4 4"]')!;
    const numbers = sector.getAttribute("d")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    expect(numbers[2]).toBeLessThan(200);
    expect(numbers[9]).toBeLessThan(200);
    for (const km of [7.5, 15, 22.5, 30]) expect(radar.textContent).toContain(km + " km");
    expect(screen.getByRole("status")).toHaveTextContent("نشط");
  });
});
