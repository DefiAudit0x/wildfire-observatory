import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import HeaderBar from "../layout/HeaderBar";
import TabBar from "../layout/TabBar";
import LocationStatusBar from "../layout/LocationStatusBar";
import ProximityAlertBar from "../layout/ProximityAlertBar";
import SosFab from "../layout/SosFab";
import AppFooter from "../layout/AppFooter";
import HomeHub from "../HomeHub";
import type { TabId } from "../../types";
import type { ProximityAlert } from "../../hooks/useProximityAlerts";
import { DATASET_KEYS, type DatasetHealth, type DatasetKey } from "../../utils/datasetHealth";

const health = Object.fromEntries(DATASET_KEYS.map(key => [key, { lastSuccess: Date.now(), lastAttemptOk: true }])) as Record<DatasetKey, DatasetHealth>;
const alerts: ProximityAlert[] = [{ id: "shell-threat", lat: 36.75, lng: 3.06, locationName: "Alger", wilaya: "Alger", description: "", severity: "critical", status: "verified", timestamp: new Date().toISOString(), consensusCount: 3, distance: 1.2, isNear: true, thresholdKm: 10 }];
function Shell({ isArabic: initialArabic = true, privileged = false }) {
  const [isArabic, setArabic] = useState(initialArabic);
  const [activeTab, setTab] = useState<TabId>("home");
  const [consent, setConsent] = useState(false);
  const [muted, setMuted] = useState(false);
  const [read, setRead] = useState(false);
  return <div dir={isArabic ? "rtl" : "ltr"} lang={isArabic ? "ar" : "fr"} className="flex min-h-dvh flex-col bg-page text-text">
    <HeaderBar isArabic={isArabic} lang={isArabic ? "ar" : "fr"} notifications={[{ id: "shell-notification", deviceId: "storybook", titleAr: "الإشعارات", titleFr: "Notifications", bodyAr: "بيانات قديمة", bodyFr: "Données anciennes", type: "warning", read, timestamp: new Date().toISOString() }]} lastRefreshed={Date.now()} lastBackendContact={Date.now()} datasetHealth={health} loading={false} meshStatus="online" meshNodeCount={1} onToggleLang={() => setArabic(value => !value)} onRefresh={() => {}} onMarkRead={() => setRead(true)} />
    <ProximityAlertBar isArabic={isArabic} activeAlerts={alerts} isMuted={muted} onToggleMute={() => setMuted(value => !value)} onShowThreat={() => setTab("map")} />
    <LocationStatusBar isArabic={isArabic} userLocation={{ lat: 36.75, lng: 3.06 }} geoError={null} isLocating={false} isLocationStale={false} lastFixAt={Date.now()} lastFixAccuracy={15} onRequestLocation={() => {}} locationSharingConsent={consent} onToggleLocationConsent={setConsent} />
    <TabBar isArabic={isArabic} activeTab={activeTab} privilegedTabVisible={privileged} rosterVisible={privileged} onSelectTab={setTab} />
    <div className="mx-auto min-h-[50dvh] w-full max-w-7xl flex-1 bg-page px-4 py-5 md:px-8">
      <section id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-trigger-${activeTab}`} aria-label={isArabic ? "المحتوى الرئيسي" : "Contenu principal"}>
        {activeTab === "home" && <HomeHub lang={isArabic ? "ar" : "fr"} reportsCount={0} sosCount={0} reports={[]} satellites={[]} userLocation={null} syncState="never" onNavigate={setTab} onTriggerSOS={() => {}} />}
      </section>
    </div>
    <SosFab isArabic={isArabic} onTrigger={() => {}} />
    <AppFooter isArabic={isArabic} />
  </div>;
}
const meta = { title: "Shell/Application", component: Shell, args: { isArabic: true, privileged: false } } satisfies Meta<typeof Shell>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ArabicRTL: Story = { globals: { direction: "rtl" } };
export const FrenchLTR: Story = { args: { isArabic: false }, globals: { direction: "ltr" } };
export const StaffRTL: Story = { args: { privileged: true }, globals: { direction: "rtl" } };
export const StaffLTR: Story = { args: { isArabic: false, privileged: true }, globals: { direction: "ltr" } };
