import { useCallback, useEffect, useMemo, useSyncExternalStore, useState } from "react";
import { Language, TabId } from "./types";
import { useSessionProbe } from "./hooks/useSessionProbe";
import { useStaffSession } from "./hooks/useAuth";
import { useGeolocation } from "./hooks/useGeolocation";
import { useObservatoryData } from "./hooks/useObservatoryData";
import { useProximityAlerts } from "./hooks/useProximityAlerts";
import { getReporterBadge, subscribeReporterBadge } from "./utils/badgeStore";
import HeaderBar from "./components/layout/HeaderBar";
import TabBar from "./components/layout/TabBar";
import ProximityAlertBar from "./components/layout/ProximityAlertBar";
import LocationStatusBar from "./components/layout/LocationStatusBar";
import SosFab from "./components/layout/SosFab";
import AppFooter from "./components/layout/AppFooter";
import MainContent from "./components/layout/MainContent";
import TrappedSOSModal from "./components/TrappedSOSModal";
import { getNearestActiveThreat } from "./utils/threats";
import { computeSyncState } from "./utils/datasetHealth";
import { describeConfirmationError } from "./utils/confirmationErrors";
import useToasts from "./hooks/useToasts";
import ToastStack from "./components/ui/ToastStack";

export default function App() {
  const [lang, setLang] = useState<Language>("ar");
  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [mapClickedCoords, setMapClickedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [reportSelectionVersion, setReportSelectionVersion] = useState(0);
  const [showTrappedModal, setShowTrappedModal] = useState(false);

  const isArabic = lang === "ar";
  // Fix 48 (NHTMLCONT-1): the shell fixes `<html lang="ar">` at build
  // time, and switching languages never updated the document element —
  // French UI content inherited Arabic language metadata for assistive
  // speech/language tools. Sync the document language from the same
  // state that drives the UI, on mount and on every toggle.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const privilegedTabVisible = useSessionProbe();
  const { session: staffSession } = useStaffSession();
  const rosterVisible = staffSession.authenticated;
  // Trusted reporter is a short-lived UI convenience derived only from a
  // server-verified badge result. It is not authorization and never replaces
  // backend role checks; it only selects the operator alert tone locally.
  const badgeCode = useSyncExternalStore(subscribeReporterBadge, getReporterBadge);
  const isTrustedReporter = Boolean(badgeCode);

  const {
    userLocation,
    geoError,
    isLocating,
    isLocationStale,
    lastFixAt,
    lastFixAccuracy,
    refetch: requestLocation,
    locationSharingConsent,
    setLocationConsent,
  } = useGeolocation(isArabic);
  const {
    reports,
    satellites,
    satellitesPartial,
    wilayas,
    sosCalls,
    notifications,
    loading,
    lastRefreshed,
    lastBackendContact,
    datasetHealth,
    meshStatus,
    meshNodeCount,
    fetchData,
    handleCreateReport,
    handleConfirmReport,
    confirmError,
    clearConfirmError,
    handleMarkNotificationRead,
  } = useObservatoryData();

  // W-M9: citizen confirmation failures were silently swallowed — the hook
  // exposed confirmError but no surface rendered it, so a failed upvote
  // just re-enabled the button with zero explanation. Every failure now
  // surfaces as a toast (translated code, or the bounded server message).
  const { toasts, push } = useToasts();
  useEffect(() => {
    if (!confirmError) return;
    push(describeConfirmationError(confirmError, isArabic), "error");
    clearConfirmError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmError]);

    const { activeAlerts, isMuted, setIsMuted } = useProximityAlerts(reports, userLocation, isTrustedReporter);
  const [syncNow, setSyncNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setSyncNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const { sync: syncState } = computeSyncState(datasetHealth, syncNow);
  const handleToggleLang = useCallback(() => setLang((prev) => (prev === "ar" ? "fr" : "ar")), []);

  const handleMapClick = useCallback((lat: number, lng: number) => {
    // Prefill the report form with the clicked coordinates and drop any
    // previously selected pin so the form relates to the new spot.
    setMapClickedCoords({ lat, lng });
    setSelectedReportId(null);
    setActiveTab("report");
  }, []);

  const handleSelectReport = useCallback((id: string) => {
    setSelectedReportId(id);
    setReportSelectionVersion((version) => version + 1);
    setMapClickedCoords(null);
    setActiveTab("map");
  }, []);

  // "View the nearest threat on the map": highlights the closest active alert.
  // useProximityAlerts sorts its list by distance (ascending), so [0] IS the
  // nearest one — this never relies on server ordering.
  const handleShowThreatOnMap = useCallback(() => {
    if (activeAlerts.length > 0 && userLocation) {
      setSelectedReportId(activeAlerts[0].id);
      // CodeRabbit (PR #215): same as handleSelectReport — the map's
      // fly-to effect depends on [selectedReportId, selectionVersion], so
      // without the bump a threat already selected never recentres when
      // the user explicitly asks to be taken to it.
      setReportSelectionVersion((version) => version + 1);
      setMapClickedCoords(null);
      setActiveTab("map");
    }
  }, [activeAlerts, userLocation]);

  const handleNavigate = useCallback((tab: TabId) => setActiveTab(tab), []);

  useEffect(() => {
    if (activeTab === "command" && !privilegedTabVisible) {
      setActiveTab("home");
    } else if (activeTab === "roster" && !rosterVisible) {
      setActiveTab("home");
    }
  }, [activeTab, privilegedTabVisible, rosterVisible]);

  // Only fresh, verified citizen reports within the shared 10 km nearby
  // radius qualify for the SOS modal's confirmed imminent-danger label.
  const nearestThreat = useMemo(() => {
    if (!userLocation) return null;

    const { nearbySources } = getNearestActiveThreat({
      lat: userLocation.lat,
      lng: userLocation.lng,
      reports,
      satellites,
      // Fix 25b doctrine (EvacuationRadar): the freshness check reads the
      // clock, so the memo must re-evaluate as time passes. Without a clock
      // dep, a verified report keeps `confirmed: true` past the 30-min
      // window whenever polls fail and the reports reference stays put,
      // and TrappedSOSModal keeps showing the imminent-danger label from
      // that stale object. The 30 s syncNow clock drives the re-check.
      now: syncNow,
    });

    const confirmed = nearbySources.filter((source) => source.kind === "report" && source.status === "verified");
    const nearest = confirmed.reduce<(typeof confirmed)[number] | null>(
      (closest, source) => !closest || source.distanceKm < closest.distanceKm ? source : closest,
      null
    );
    return nearest ? { distanceM: Math.round(nearest.distanceKm * 1000), kind: nearest.kind, confirmed: true } : null;
  }, [userLocation, reports, satellites, syncNow]);

  return (
    <div className="min-h-screen bg-page text-text font-sans flex flex-col selection:bg-phosphor selection:text-page" dir={isArabic ? "rtl" : "ltr"}>
      <HeaderBar
        isArabic={isArabic}
        lang={lang}
        notifications={notifications}
        lastRefreshed={lastRefreshed}
        lastBackendContact={lastBackendContact}
        datasetHealth={datasetHealth}
        loading={loading}
        meshStatus={meshStatus}
        meshNodeCount={meshNodeCount}
        onToggleLang={handleToggleLang}
        onRefresh={fetchData}
        onMarkRead={handleMarkNotificationRead}
      />

      {/* REAL-TIME PROXIMITY DETECTION & NOTIFICATION ALERTS HUD */}
      {activeAlerts.length > 0 && (
        <ProximityAlertBar
          isArabic={isArabic}
          activeAlerts={activeAlerts}
          isMuted={isMuted}
          onToggleMute={() => setIsMuted((prev) => !prev)}
          onShowThreat={handleShowThreatOnMap}
        />
      )}

      {/* Location surface (audit): ALWAYS visible — consent stays revocable
          and GPS errors stay surfaced even when the alert zone is empty
          (ProximityAlertBar only renders while activeAlerts > 0). */}
      <LocationStatusBar
        isArabic={isArabic}
        userLocation={userLocation}
        geoError={geoError}
        isLocating={isLocating}
        isLocationStale={isLocationStale}
        lastFixAt={lastFixAt}
        lastFixAccuracy={lastFixAccuracy}
        onRequestLocation={requestLocation}
        locationSharingConsent={locationSharingConsent}
        onToggleLocationConsent={setLocationConsent}
      />

      <TabBar
        isArabic={isArabic}
        activeTab={activeTab}
        privilegedTabVisible={privilegedTabVisible}
        rosterVisible={rosterVisible}
        onSelectTab={handleNavigate}
      />

      <MainContent
        isArabic={isArabic}
        lang={lang}
        activeTab={activeTab}
        reports={reports}
        satellites={satellites}
        satellitesPartial={satellitesPartial}
        wilayas={wilayas}
        sosCalls={sosCalls}
        userLocation={userLocation}
        isLocationStale={isLocationStale}
        locationAccuracy={lastFixAccuracy}
        mapClickedCoords={mapClickedCoords}
        selectedReportId={selectedReportId}
        reportSelectionVersion={reportSelectionVersion}
        privilegedTabVisible={privilegedTabVisible}
        rosterVisible={rosterVisible}
        syncState={syncState}
        reportsHealth={datasetHealth.reports}
        onMapClick={handleMapClick}
        onConfirmReport={handleConfirmReport}
        onCreateReport={handleCreateReport}
        onSelectReport={handleSelectReport}
        onNavigate={handleNavigate}
        onTriggerSOS={() => setShowTrappedModal(true)}
        onRefresh={fetchData}
        onClearMapPin={() => setMapClickedCoords(null)}
      />

      {/* SOS FLOATING ACTION BUTTON */}
      <SosFab isArabic={isArabic} onTrigger={() => setShowTrappedModal(true)} />

      {/* Trapped Person SOS Modal */}
      {showTrappedModal && (
        <TrappedSOSModal
          lang={lang}
          onClose={() => {
            setShowTrappedModal(false);
            fetchData();
          }}
          userLocation={userLocation}
          nearestThreat={nearestThreat}
        />
      )}

      {/* BRAND FOOTER */}
      <AppFooter isArabic={isArabic} />

      {/* W-M9: global action feedback (confirmation failures, …) */}
      <ToastStack toasts={toasts} />
    </div>
  );
}
