import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import type { Report, SatelliteHotspot } from "../../src/types";
import SafetyGuides from "../../src/components/SafetyGuides";
import EvacuationRadar from "../../src/components/EvacuationRadar";
import SafeEvacuation from "../../src/components/SafeEvacuation";
import VolunteerRegistration from "../../src/components/VolunteerRegistration";

vi.mock("../../src/utils/live", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../src/lib/basemap", () => ({ getCartoKey: async () => null, cartoUrl: () => "" }));

const timestamp = new Date().toISOString();
const reports: Report[] = [{
  id: "r-1",
  lat: 36.81,
  lng: 7.61,
  locationName: "بلاغ اختبار",
  wilaya: "الجزائر - عنابة (Algérie - Annaba)",
  description: "بلاغ اختبار",
  severity: "high",
  status: "pending",
  timestamp,
  consensusCount: 1,
} as Report];
const satellites: SatelliteHotspot[] = [{
  id: "s-1",
  lat: 36.82,
  lng: 7.62,
  confidence: 90,
  brightness: 400,
  scanTime: timestamp,
  satellite: "VIIRS",
  wilaya: "",
} as SatelliteHotspot];

const zone = {
  id: "zone-a",
  nameAr: "مركز أ",
  nameFr: "Centre A",
  capacity: 1000,
  lat: 36.81,
  lng: 7.61,
  hasMedical: true,
  isActive: true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.lang = "en";
  document.documentElement.removeAttribute("dir");
});

describe.each([
  { dir: "rtl", lang: "ar" },
  { dir: "ltr", lang: "fr" },
] as const)("phase 6 accessibility ($dir)", ({ dir, lang }) => {
  it("audits guides, radar, evacuation and volunteer screens", async () => {
    const isArabic = lang === "ar";
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "/api/config") return new Response(JSON.stringify({}), { status: 200 });
      if (url === "/api/safezones") return new Response(JSON.stringify([zone]), { status: 200 });
      if (url.startsWith("https://api.open-meteo.com")) return new Response(JSON.stringify({ current: { time: new Date().toISOString(), temperature_2m: 25, wind_speed_10m: 20, wind_direction_10m: 90 } }), { status: 200 });
      if (url.startsWith("https://router.project-osrm.org")) return new Response(JSON.stringify({ routes: [{ distance: 5000, duration: 600, geometry: { coordinates: [[7.6, 36.8], [7.61, 36.81]] } }] }), { status: 200 });
      return new Response("{}", { status: 404 });
    }));

    const root = document.createElement("div");
    root.lang = lang;
    root.dir = dir;
    document.body.append(root);
    const { unmount } = render(<><h1 className="sr-only">{isArabic ? "دليل السلامة" : "Guide de sécurité"}</h1><SafetyGuides lang={lang} /></>, { container: root });
    let result = await axe.run(root, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    unmount();

    const radarRoot = document.createElement("div");
    radarRoot.lang = lang;
    radarRoot.dir = dir;
    document.body.append(radarRoot);
    render(<><h1 className="sr-only">{isArabic ? "الرادار" : "Radar"}</h1><EvacuationRadar reports={reports} satellites={satellites} userLocation={{ lat: 36.8, lng: 7.6 }} lang={lang} /></>, { container: radarRoot });
    expect(screen.getByRole("img", { name: isArabic ? "رادار تكتيكي" : "Radar tactique" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /بلاغ|signalement/ })).toBeInTheDocument());
    await screen.findByText(isArabic ? "بيانات الرياح حديثة" : "Vent récent");
    result = await axe.run(radarRoot, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    screen.getByRole("button", { name: /بلاغ|signalement/ }).focus();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /بلاغ|signalement/ }));
    cleanup();

    const evacuationRoot = document.createElement("div");
    evacuationRoot.lang = lang;
    evacuationRoot.dir = dir;
    document.body.append(evacuationRoot);
    render(<><h1 className="sr-only">{isArabic ? "الإخلاء" : "Évacuation"}</h1><SafeEvacuation lang={lang} userLocation={{ lat: 36.8, lng: 7.6 }} reports={reports} satellites={satellites} /></>, { container: evacuationRoot });
    await screen.findByText(isArabic ? "مركز أ" : "Centre A");
    result = await axe.run(evacuationRoot, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    cleanup();

    const volunteerRoot = document.createElement("div");
    volunteerRoot.lang = lang;
    volunteerRoot.dir = dir;
    document.body.append(volunteerRoot);
    render(<><h1 className="sr-only">{isArabic ? "المتطوعون" : "Volontariat"}</h1><VolunteerRegistration lang={lang} /></>, { container: volunteerRoot });
    expect(screen.getByLabelText(isArabic ? "الاسم الكامل *" : "Nom complet *")).toBeInTheDocument();
    result = await axe.run(volunteerRoot, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
  }, 15000);
});
