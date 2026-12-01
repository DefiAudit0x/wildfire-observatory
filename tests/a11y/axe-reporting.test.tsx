import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import ReportForm from "../../src/components/ReportForm";

const offlineDraft = {
  id: "a11y-offline-draft",
  lat: "36.75",
  lng: "3.06",
  locationName: "Alger",
  wilaya: "الجزائر (Alger)",
  severity: "medium",
  description: "Signalement hors-ligne",
  reporterName: "",
  reporterPhone: "",
  reporterType: "citizen",
  reporterBadgeCode: "",
  image: null,
  timestamp: "2026-11-30T10:30:00.000Z",
  queuedAt: "2026-11-30T10:30:00.000Z",
  createdAt: "2026-11-30T10:30:00.000Z",
  retryCount: 0,
};

vi.mock("../../src/utils/offlineDraftStore", () => ({
  loadOfflineDrafts: vi.fn(),
  replaceOfflineDrafts: vi.fn(async (records) => records),
  removeOfflineDrafts: vi.fn(async () => undefined),
}));

vi.mock("../../src/utils/badgeStore", () => ({ setReporterBadge: vi.fn() }));

// Isolate the presentation of the already-processed preview image; the
// component and all unrelated hooks remain the real implementations.
vi.mock("../../src/hooks/reportForm/useReportImage", () => ({
  useReportImage: () => ({
    image: "data:image/jpeg;base64,cGxhY2Vob2xkZXI=",
    originalSize: "64 KB",
    compressedSize: "32 KB",
    isCompressing: false,
    uploadWarning: null,
    edgeAiStatus: null,
    handleImageChange: vi.fn(),
    applyCapturedImage: vi.fn(),
    runEdgeAiPreScan: vi.fn(),
    resetImage: vi.fn(),
  }),
}));

import { loadOfflineDrafts } from "../../src/utils/offlineDraftStore";

const mediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
const onlineDescriptor = Object.getOwnPropertyDescriptor(navigator, "onLine");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadOfflineDrafts).mockResolvedValue([offlineDraft]);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } })));
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(() => new Promise<MediaStream>(() => undefined)) } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (onlineDescriptor) Object.defineProperty(navigator, "onLine", onlineDescriptor);
  else Reflect.deleteProperty(navigator, "onLine");
  if (mediaDevicesDescriptor) Object.defineProperty(navigator, "mediaDevices", mediaDevicesDescriptor);
  else Reflect.deleteProperty(navigator, "mediaDevices");
  document.documentElement.lang = "en";
  document.documentElement.removeAttribute("dir");
});

describe.each([
  { dir: "rtl", lang: "ar", cameraButton: "كاميرا ميدانية وبوصلة" },
  { dir: "ltr", lang: "fr", cameraButton: "Caméra & Boussole" },
] as const)("reporting accessibility ($dir)", ({ dir, lang, cameraButton }) => {
  it("audits labelled fields, image preview, offline queue and camera controls", async () => {
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    const isArabic = lang === "ar";
    render(
      <main lang={lang} dir={dir}>
        <h1>{isArabic ? "إرسال بلاغ" : "Nouveau signalement"}</h1>
        <ReportForm mapClickedCoords={null} onSubmit={async () => ({})} lang={lang} syncState="live" />
      </main>
    );

    expect(await screen.findByText(isArabic ? /مسودة بانتظار المزامنة/ : /brouillon\(s\) en attente de synchronisation/)).toBeInTheDocument();
    const preview = screen.getByRole("img");
    expect(preview).toHaveAttribute("alt", isArabic ? "التقاط أو إرفاق صورة ميدانية (تُضغط تلقائياً)" : "Prendre / Joindre une photo (compressée auto)");
    expect(screen.getByLabelText(isArabic ? "خط العرض (Latitude)" : "Latitude")).toBeInTheDocument();
    expect(screen.getByLabelText(isArabic ? "الوصف التفصيلي وحالة النيران" : "Description et détails du feu")).toBeInTheDocument();
    expect(screen.getByLabelText(isArabic ? "التقاط أو إرفاق صورة ميدانية (تُضغط تلقائياً)" : "Prendre / Joindre une photo (compressée auto)")).toBeInTheDocument();

    const firstScan = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(firstScan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: cameraButton }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: isArabic ? /إغلاق الكاميرا/ : /CLOSE FEED/ })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: isArabic ? "اتجاه يدوي أو قراءة المستشعر" : "Direction manuelle ou lecture du capteur" })).toBeInTheDocument();

    await waitFor(async () => {
      const cameraScan = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
      expect(cameraScan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    });
    expect(document.querySelector("input[type=range][aria-labelledby='report-pitch-label']")).toBeTruthy();
  }, 15000);
});
