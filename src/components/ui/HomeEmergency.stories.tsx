import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import HomeHub from "../HomeHub";
import EmergencyContactsCard from "../layout/EmergencyContactsCard";
import TrappedSOSModal from "../TrappedSOSModal";
import { Button } from "./Button";

function HomeEmergency({ lang = "ar", component = "home" }: { lang?: "ar" | "fr"; component?: "home" | "contacts" | "sos" }) {
  const [open, setOpen] = useState(false);
  const reports = [0, 1].map(index => ({ id: `home-${index}`, lat: 36.75 + index * 0.04, lng: 3.06, locationName: "Alger", wilaya: "Alger", description: "", severity: "critical" as const, status: "verified" as const, timestamp: new Date().toISOString(), consensusCount: 3 }));
  return <div dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="min-h-dvh bg-page p-4 text-text">
    {component === "home" && <HomeHub lang={lang} reportsCount={2} sosCount={1} reports={reports} userLocation={{ lat: 36.75, lng: 3.06 }} syncState="live" onNavigate={() => {}} onTriggerSOS={() => setOpen(true)} />}
    {component === "contacts" && <EmergencyContactsCard isArabic={lang === "ar"} />}
    {component === "sos" && <Button onClick={() => setOpen(true)}>{lang === "ar" ? "نداء استغاثة طارئ" : "SOS Urgence"}</Button>}
    {open && <TrappedSOSModal lang={lang} onClose={() => setOpen(false)} userLocation={{ lat: 36.75, lng: 3.06 }} nearestThreat={{ kind: "report", confirmed: true, distanceM: 500 }} />}
  </div>;
}
const meta = { title: "Emergency/HomeActions", component: HomeEmergency, args: { lang: "ar" }, parameters: { mockData: [] }, beforeEach: () => {
  // Isolate profile reads/writes and SOS submission from any application server.
  const originalFetch = window.fetch;
  window.fetch = async (input, init) => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (path.startsWith("/api/sos")) return new Response(JSON.stringify(init?.method === "POST" ? { id: "storybook-sos" } : {}), { status: 200, headers: { "Content-Type": "application/json" } });
    return originalFetch(input, init);
  };
  return () => { window.fetch = originalFetch; };
} } satisfies Meta<typeof HomeEmergency>;
export default meta;
type Story = StoryObj<typeof meta>;
export const HomeRTL: Story = { globals: { direction: "rtl" } };
export const HomeLTR: Story = { args: { lang: "fr" }, globals: { direction: "ltr" } };
export const ContactsRTL: Story = { args: { component: "contacts" }, globals: { direction: "rtl" } };
export const ContactsLTR: Story = { args: { component: "contacts", lang: "fr" }, globals: { direction: "ltr" } };
export const SosRTL: Story = { args: { component: "sos" }, globals: { direction: "rtl" } };
export const SosLTR: Story = { args: { component: "sos", lang: "fr" }, globals: { direction: "ltr" } };
