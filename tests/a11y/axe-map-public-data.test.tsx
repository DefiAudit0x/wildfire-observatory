import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import type { Report, SatelliteHotspot, WilayaStatus } from "../../src/types";
import MainContent from "../../src/components/layout/MainContent";

vi.mock("../../src/lib/basemap", () => ({ getCartoKey: async () => null, cartoUrl: () => "" }));

const reports: Report[] = [{
  id: "a11y-map-report",
  lat: 36.75,
  lng: 3.06,
  locationName: "Alger",
  wilaya: "Alger",
  description: "Signalement de test",
  severity: "high",
  status: "pending",
  timestamp: "2026-11-30T10:30:00.000Z",
  consensusCount: 2,
}];
const satellites: SatelliteHotspot[] = [{
  id: "a11y-map-hotspot",
  lat: 36.82,
  lng: 3.2,
  brightness: 399.4,
  confidence: 88,
  scanTime: "2026-11-30T10:00:00.000Z",
  satellite: "VIIRS",
  wilaya: "Alger",
}];
const wilayas: WilayaStatus[] = [{
  nameAr: "الجزائر",
  nameFr: "Alger",
  activeFires: 1,
  satelliteHotspots: 1,
  severity: "high",
  evacuationRecommended: false,
  emergencyPhone: "1021",
}];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.lang = "en";
  document.documentElement.removeAttribute("dir");
});

describe.each([
  { dir: "rtl", lang: "ar", isArabic: true },
  { dir: "ltr", lang: "fr", isArabic: false },
] as const)("map and public data accessibility ($dir)", ({ dir, lang, isArabic }) => {
  it("audits statistics, map shell, report feed, wilaya list and the open popup", async () => {
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ buckets: [] }), { status: 200, headers: { "Content-Type": "application/json" } })));

    const props = {
      isArabic,
      lang,
      activeTab: "map",
      reports,
      satellites,
      wilayas,
      sosCalls: [],
      userLocation: null,
      mapClickedCoords: null,
      selectedReportId: null,
      privilegedTabVisible: false,
      rosterVisible: false,
      syncState: "live",
      reportsHealth: { lastSuccess: Date.now(), lastAttemptOk: true },
      onMapClick: () => undefined,
      onConfirmReport: async () => true,
      onCreateReport: async () => undefined,
      onSelectReport: () => undefined,
      onNavigate: () => undefined,
      onTriggerSOS: () => undefined,
      onRefresh: () => undefined,
      onClearMapPin: () => undefined,
    } satisfies Parameters<typeof MainContent>[0];

    const { container } = render(<div lang={lang} dir={dir}><h1>{isArabic ? "المرصد والخريطة" : "Observatoire & Carte"}</h1><MainContent {...props} /></div>);
    await waitFor(() => expect(container.querySelector(".leaflet-container")).toBeTruthy(), { timeout: 7000 });
    expect(screen.getByRole("combobox", { name: isArabic ? "فلاتر العرض" : "Filtres" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: isArabic ? "سجل البلاغات الميدانية الأخيرة" : "Flux des signalements citoyens récents" })).toBeTruthy();
    expect(screen.getByText(isArabic ? "حالة الولايات والمناطق في شمال إفريقيا" : "Statut des Wilayas et Régions (Afrique du Nord)")).toBeInTheDocument();

    const reportMarker = await waitFor(() => {
      const marker = container.querySelector(".custom-citizen-icon") as HTMLElement | null;
      expect(marker).toBeTruthy();
      return marker!;
    }, { timeout: 5000 });
    fireEvent.click(reportMarker);
    const confirm = await screen.findByRole("button", { name: isArabic ? /تأكيد وجود حريق/ : /Confirmer le feu/ });
    confirm.focus();
    expect(confirm).toHaveFocus();

    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
  }, 15000);
});
