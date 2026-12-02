import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Report, SatelliteHotspot } from "../../types";
import SafetyGuides from "../SafetyGuides";
import EvacuationRadar from "../EvacuationRadar";
import SafeEvacuation from "../SafeEvacuation";
import "leaflet/dist/leaflet.css";
import VolunteerRegistration from "../VolunteerRegistration";

const fixtureTimestamp = new Date().toISOString();
const reportFixtures: Report[] = [
  {
    id: "r-1",
    lat: 36.81,
    lng: 7.61,
    locationName: "بلاغ اختبار",
    wilaya: "الجزائر - عنابة (Algérie - Annaba)",
    description: "بلاغ اختبار",
    severity: "high",
    status: "pending",
    timestamp: fixtureTimestamp,
    consensusCount: 1,
  } as Report,
  {
    id: "r-verified",
    lat: 36.805,
    lng: 7.605,
    locationName: "بلاغ موثق",
    wilaya: "الجزائر - عنابة (Algérie - Annaba)",
    description: "بلاغ موثق",
    severity: "critical",
    status: "verified",
    timestamp: fixtureTimestamp,
    consensusCount: 4,
  } as Report,
];
const satelliteFixtures: SatelliteHotspot[] = [{
  id: "s-1",
  lat: 36.82,
  lng: 7.62,
  confidence: 90,
  brightness: 400,
  scanTime: fixtureTimestamp,
  satellite: "VIIRS",
  wilaya: "",
} as SatelliteHotspot];

const zones = [{
  id: "zone-a",
  nameAr: "مركز أ",
  nameFr: "Centre A",
  capacity: 1000,
  lat: 36.81,
  lng: 7.61,
  hasMedical: true,
  isActive: true,
}];

function Screen({ screen, lang }: { screen: "guides" | "radar" | "evacuation" | "volunteer"; lang: "ar" | "fr" }) {
  const userLocation = { lat: 36.8, lng: 7.6 };
  // A <main> landmark: the browser axe check requires one (landmark-one-main).
  if (screen === "guides") return <main className="mx-auto w-full max-w-4xl" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}><SafetyGuides lang={lang} /></main>;
  if (screen === "radar") return <main><EvacuationRadar reports={reportFixtures} satellites={satelliteFixtures} userLocation={userLocation} lang={lang} /></main>;
  if (screen === "evacuation") return <main className="mx-auto w-full max-w-6xl" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}><SafeEvacuation lang={lang} userLocation={userLocation} reports={reportFixtures} satellites={satelliteFixtures} /></main>;
  return <main><VolunteerRegistration lang={lang} /></main>;
}

const meta = {
  title: "Observatory/Guides Radar Evacuation Volunteer",
  component: Screen,
  args: { screen: "guides", lang: "ar" },
  beforeEach: () => {
    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      let parsedUrl: URL | null = null;
      try {
        parsedUrl = new URL(url, window.location.origin);
      } catch {
        // Invalid URLs fall through to the original fetch behavior.
      }
      if (url === "/api/config") return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
      if (url === "/api/safezones") return new Response(JSON.stringify(zones), { status: 200, headers: { "Content-Type": "application/json" } });
      if (parsedUrl?.protocol === "https:" && parsedUrl.hostname === "api.open-meteo.com") return new Response(JSON.stringify({ current: { temperature_2m: 25, wind_speed_10m: 20, wind_direction_10m: 90 } }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (parsedUrl?.protocol === "https:" && parsedUrl.hostname === "router.project-osrm.org") return new Response(JSON.stringify({ routes: [{ distance: 5000, duration: 600, geometry: { coordinates: [[7.6, 36.8], [7.61, 36.81]] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      return originalFetch(input, init);
    };
    return () => { window.fetch = originalFetch; };
  },
} satisfies Meta<typeof Screen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SafetyGuidesArabicRTL: Story = { args: { screen: "guides", lang: "ar" }, globals: { direction: "rtl" } };
export const SafetyGuidesFrenchLTR: Story = { args: { screen: "guides", lang: "fr" }, globals: { direction: "ltr" } };
export const EvacuationRadarArabicRTL: Story = { args: { screen: "radar", lang: "ar" }, globals: { direction: "rtl" } };
export const EvacuationRadarFrenchLTR: Story = { args: { screen: "radar", lang: "fr" }, globals: { direction: "ltr" } };
export const SafeEvacuationArabicRTL: Story = { args: { screen: "evacuation", lang: "ar" }, globals: { direction: "rtl" } };
export const SafeEvacuationFrenchLTR: Story = { args: { screen: "evacuation", lang: "fr" }, globals: { direction: "ltr" } };
export const VolunteerArabicRTL: Story = { args: { screen: "volunteer", lang: "ar" }, globals: { direction: "rtl" } };
export const VolunteerFrenchLTR: Story = { args: { screen: "volunteer", lang: "fr" }, globals: { direction: "ltr" } };
