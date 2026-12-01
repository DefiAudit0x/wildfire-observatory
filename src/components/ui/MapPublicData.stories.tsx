import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Report, SatelliteHotspot, WilayaStatus } from "../../types";
import MainContent from "../layout/MainContent";

const reports: Report[] = [
  {
    id: "map-report-pending",
    lat: 36.75,
    lng: 3.06,
    locationName: "Alger",
    wilaya: "Alger",
    description: "Signalement de démonstration pour le flux cartographique.",
    severity: "high",
    status: "pending",
    timestamp: "2026-11-30T10:30:00.000Z",
    consensusCount: 2,
    clusterSize: 2,
    clusterId: "map-story-cluster",
    isClusterLeader: true,
  },
  {
    id: "map-report-verified",
    lat: 36.9,
    lng: 3.15,
    locationName: "Blida",
    wilaya: "Blida",
    description: "Signalement confirmé de démonstration.",
    severity: "critical",
    status: "verified",
    reporterType: "official",
    timestamp: "2026-11-30T09:15:00.000Z",
    consensusCount: 5,
  },
];

const satellites: SatelliteHotspot[] = [{
  id: "map-hotspot-1",
  lat: 36.82,
  lng: 3.2,
  brightness: 399.4,
  confidence: 88,
  scanTime: "2026-11-30T10:00:00.000Z",
  satellite: "VIIRS",
  wilaya: "Alger",
}];

const wilayas: WilayaStatus[] = [
  { nameAr: "الجزائر", nameFr: "Alger", activeFires: 2, satelliteHotspots: 1, severity: "high", evacuationRecommended: false, emergencyPhone: "1021" },
  { nameAr: "البليدة", nameFr: "Blida", activeFires: 1, satelliteHotspots: 0, severity: "critical", evacuationRecommended: true, emergencyPhone: "1021" },
  { nameAr: "تيزي وزو", nameFr: "Tizi Ouzou", activeFires: 0, satelliteHotspots: 0, severity: "unknown", observationCoverage: "unavailable", evacuationRecommended: false, emergencyPhone: "1021" },
];

function MapPublicData({ lang = "ar" }: { lang?: "ar" | "fr" }) {
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const isArabic = lang === "ar";
  const props = {
    isArabic,
    lang,
    activeTab: "map",
    reports,
    satellites,
    satellitesPartial: false,
    wilayas,
    sosCalls: [],
    userLocation: null,
    mapClickedCoords: null,
    selectedReportId: null,
    reportSelectionVersion: 0,
    privilegedTabVisible: false,
    rosterVisible: false,
    syncState: "live",
    reportsHealth: { lastSuccess: Date.now(), lastAttemptOk: true },
    onMapClick: () => undefined,
    onConfirmReport: async (id: string) => { setConfirmedId(id); return true; },
    onCreateReport: async () => undefined,
    onSelectReport: () => undefined,
    onNavigate: () => undefined,
    onTriggerSOS: () => undefined,
    onRefresh: () => undefined,
    onClearMapPin: () => undefined,
  } satisfies Parameters<typeof MainContent>[0];

  return <div dir={isArabic ? "rtl" : "ltr"} lang={lang} data-confirmed-report={confirmedId ?? undefined}>
    <MainContent {...props} />
  </div>;
}

const meta = {
  title: "Observatory/Map Public Data",
  component: MapPublicData,
  beforeEach: () => {
    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (path.startsWith("/api/history")) return new Response(JSON.stringify({ buckets: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (path === "/api/config") return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
      return originalFetch(input, init);
    };
    return () => { window.fetch = originalFetch; };
  },
} satisfies Meta<typeof MapPublicData>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ArabicRTL: Story = { globals: { direction: "rtl" } };
export const FrenchLTR: Story = { args: { lang: "fr" }, globals: { direction: "ltr" } };
