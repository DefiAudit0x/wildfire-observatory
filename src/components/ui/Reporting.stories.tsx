import type { Meta, StoryObj } from "@storybook/react-vite";
import ReportForm from "../ReportForm";

const draft = {
  id: "storybook-report-draft",
  lat: "36.75",
  lng: "3.06",
  locationName: "Alger",
  wilaya: "الجزائر (Alger)",
  severity: "medium",
  description: "Signalement de démonstration hors-ligne.",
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

function Reporting({ lang = "ar" }: { lang?: "ar" | "fr"; withDraft?: boolean; offline?: boolean }) {
  return <main className="mx-auto w-full max-w-3xl"><ReportForm mapClickedCoords={null} onSubmit={async () => ({})} lang={lang} syncState="live" /></main>;
}

const meta = {
  title: "Observatory/Reporting",
  component: Reporting,
  args: { lang: "ar", withDraft: false, offline: false },
  beforeEach: ({ args }) => {
    const originalFetch = window.fetch;
    const indexedDbDescriptor = Object.getOwnPropertyDescriptor(window, "indexedDB");
    const onlineDescriptor = Object.getOwnPropertyDescriptor(window.navigator, "onLine");
    const previousDrafts = window.localStorage.getItem("offline_drafts");

    // Keep this story fixture in the legacy localStorage fallback so it never
    // writes to or clears the browser's real IndexedDB report queue.
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined });
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: !args.offline });
    window.localStorage.setItem("offline_drafts", JSON.stringify(args.withDraft ? [draft] : []));
    window.fetch = async () => new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });

    return () => {
      window.fetch = originalFetch;
      if (indexedDbDescriptor) Object.defineProperty(window, "indexedDB", indexedDbDescriptor);
      else Reflect.deleteProperty(window, "indexedDB");
      if (onlineDescriptor) Object.defineProperty(window.navigator, "onLine", onlineDescriptor);
      else Reflect.deleteProperty(window.navigator, "onLine");
      if (previousDrafts === null) window.localStorage.removeItem("offline_drafts");
      else window.localStorage.setItem("offline_drafts", previousDrafts);
    };
  },
} satisfies Meta<typeof Reporting>;

export default meta;
type Story = StoryObj<typeof meta>;
export const ArabicRTL: Story = { args: { lang: "ar" }, globals: { direction: "rtl" } };
export const FrenchLTR: Story = { args: { lang: "fr" }, globals: { direction: "ltr" } };
export const ArabicOfflineQueue: Story = { args: { lang: "ar", withDraft: true, offline: true }, globals: { direction: "rtl" } };
export const FrenchOfflineQueue: Story = { args: { lang: "fr", withDraft: true, offline: true }, globals: { direction: "ltr" } };
