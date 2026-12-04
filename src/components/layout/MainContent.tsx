import { lazy, Suspense } from "react";
import { Navigation, MessageSquare, Flame, Shield, HeartHandshake, MapPin, Cpu } from "lucide-react";
import { Report, SatelliteHotspot, WilayaStatus, TrappedSOS, TabId, Language } from "../../types";
import { GeoPoint } from "../../hooks/useProximityAlerts";
import ReportForm from "../ReportForm";
import StatisticsPanel from "../StatisticsPanel";
import WilayaList from "../WilayaList";
import SafetyGuides from "../SafetyGuides";
import EvacuationRadar from "../EvacuationRadar";
import VolunteerRegistration from "../VolunteerRegistration";
import TeamPanel from "../TeamPanel";
import SafeEvacuation from "../SafeEvacuation";
import HomeHub from "../HomeHub";
import EmergencyContactsCard from "./EmergencyContactsCard";
import { DatasetHealth, SyncState } from "../../utils/datasetHealth";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";

const CentralCommand = lazy(() => import("../CentralCommand"));
const InteractiveMap = lazy(() => import("../InteractiveMap"));
const AdminPanel = lazy(() => import("../AdminPanel"));
const RosterBoard = lazy(() => import("../RosterBoard"));

const PanelFallback = ({
  isArabic,
  labelAr = "لوحة القيادة",
  labelFr = "tableau de bord",
}: {
  isArabic: boolean;
  labelAr?: string;
  labelFr?: string;
}) => (
  <div role="status" aria-live="polite" className="col-span-full flex items-center justify-center py-24 text-sm font-bold text-subtle">
    {isArabic ? `جارٍ تحميل ${labelAr}...` : `Chargement de ${labelFr}...`}
  </div>
);

interface MainContentProps {
  isArabic: boolean;
  lang: Language;
  activeTab: TabId;
  reports: Report[];
  satellites: SatelliteHotspot[];
  satellitesPartial?: boolean;
  wilayas: WilayaStatus[];
  sosCalls: TrappedSOS[];
  userLocation: GeoPoint | null;
  isLocationStale?: boolean;
  locationAccuracy?: number | null;
  mapClickedCoords: GeoPoint | null;
  selectedReportId: string | null;
  reportSelectionVersion?: number;
  privilegedTabVisible: boolean;
  rosterVisible: boolean;
  syncState: SyncState;
  reportsHealth: DatasetHealth;
  onMapClick: (lat: number, lng: number) => void;
  onConfirmReport: (id: string) => Promise<boolean>;
  onCreateReport: React.ComponentProps<typeof ReportForm>["onSubmit"];
  onSelectReport: (id: string) => void;
  onNavigate: (tab: TabId) => void;
  onTriggerSOS: () => void;
  onRefresh: () => void;
  onClearMapPin: () => void;
}

export default function MainContent({
  isArabic,
  lang,
  activeTab,
  reports,
  satellites,
  satellitesPartial = false,
  wilayas,
  sosCalls,
  userLocation,
  isLocationStale,
  locationAccuracy,
  mapClickedCoords,
  selectedReportId,
  reportSelectionVersion,
  privilegedTabVisible,
  rosterVisible,
  syncState,
  reportsHealth,
  onMapClick,
  onConfirmReport,
  onCreateReport,
  onSelectReport,
  onNavigate,
  onTriggerSOS,
  onRefresh,
  onClearMapPin,
}: MainContentProps) {
  return (
    <div className="w-full flex-1 bg-page"><main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 items-start gap-6 bg-page px-4 py-5 text-foreground md:px-8 lg:grid-cols-12">
      {satellitesPartial && (
        <Card
          role="status"
          variant="status"
          className="col-span-full rounded-control border-amber/30 bg-amber/20 px-3 py-2 text-sm text-amber"
        >
          {isArabic ? "بيانات الأقمار جزئية حالياً - تُعرض رصدات المصدر المتاح فقط." : "Données satellites partielles - seules les détections de la source disponible sont affichées."}
        </Card>
      )}
      {/* Simple Emergency-First Home Screen */}
      {activeTab === "home" && (
        <div id="panel-home" role="tabpanel" aria-labelledby="tab-trigger-home" className="col-span-full ">
          <HomeHub
            onNavigate={onNavigate}
            onTriggerSOS={onTriggerSOS}
            lang={lang}
            reportsCount={reports.length}
            sosCount={sosCalls.filter((s) => s.status === "active").length}
            reports={reports}
            satellites={satellites}
            userLocation={userLocation}
            showAdminEntries={privilegedTabVisible}
            syncState={syncState}
          />
        </div>
      )}

      {/* Safe Evacuation Radar View */}
      {activeTab === "radar" && (
        <div id="panel-radar" role="tabpanel" aria-labelledby="tab-trigger-radar" className="col-span-full">
          <EvacuationRadar reports={reports} satellites={satellites} userLocation={userLocation} isLocationStale={isLocationStale} locationAccuracy={locationAccuracy} lang={lang} />
        </div>
      )}

      {/* Admin Moderation Panel View */}
      {/* AdminPanel owns its login/session gate; keep this route reachable for unauthenticated login. */}
      {activeTab === "admin" && (
        <div id="panel-admin" role="tabpanel" aria-labelledby="tab-trigger-admin" className="col-span-full">
          <Suspense fallback={<PanelFallback isArabic={isArabic} labelAr="لوحة المشرف" labelFr="espace admin" />}>
            <AdminPanel reports={reports} onRefresh={onRefresh} lang={lang} />
          </Suspense>
        </div>
      )}

      {/* Volunteer Registration full page */}
      {activeTab === "volunteer" && (
        <div id="panel-volunteer" role="tabpanel" aria-labelledby="tab-trigger-volunteer" className="col-span-full max-w-2xl mx-auto">
          <VolunteerRegistration lang={lang} />
        </div>
      )}

      {/* Team member panel (Phase 2): join by code, GPS heartbeat, mission state */}
      <div id="panel-team" role="tabpanel" aria-labelledby="tab-trigger-team" hidden={activeTab !== "team"} className="col-span-full ">
          <TeamPanel lang={lang} />
      </div>

      {/* Central Command - full-screen command dashboard */}
      {activeTab === "command" && privilegedTabVisible && (
        <div id="panel-command" role="tabpanel" aria-labelledby="tab-trigger-command" className="col-span-full">
          <Suspense fallback={<PanelFallback isArabic={isArabic} labelAr="غرفة القيادة" labelFr="commandement central" />}>
            <CentralCommand reports={reports} satellites={satellites} sosCalls={sosCalls} userLocation={userLocation} lang={lang} onRefresh={onRefresh} />
          </Suspense>
        </div>
      )}

      {/* Staff duty roster */}
      {activeTab === "roster" && rosterVisible && (
        <div id="panel-roster" role="tabpanel" aria-labelledby="tab-trigger-roster" className="col-span-full ">
          <Suspense fallback={<PanelFallback isArabic={isArabic} labelAr="جدول المناوبة" labelFr="tableau de garde" />}>
            <RosterBoard lang={lang} />
          </Suspense>
        </div>
      )}

      {/* Safe Evacuation View */}
      {activeTab === "evac" && (
        <div id="panel-evac" role="tabpanel" aria-labelledby="tab-trigger-evac" className="col-span-full ">
          <SafeEvacuation lang={lang} userLocation={userLocation} reports={reports} satellites={satellites} />
        </div>
      )}

      {/* Report is a focused full-width workflow, not a sidebar widget. */}
      {activeTab === "report" && (
        <div id="panel-report" role="tabpanel" aria-labelledby="tab-trigger-report" className="col-span-full max-w-3xl mx-auto w-full ">
          <ReportForm
            mapClickedCoords={mapClickedCoords}
            onSubmit={onCreateReport}
            lang={lang}
            reports={reports}
            wilayas={wilayas}
            syncState={syncState}
          />
          <EmergencyContactsCard isArabic={isArabic} compact />
        </div>
      )}

      {/* Normal layout columns */}
      {activeTab !== "radar" && activeTab !== "admin" && activeTab !== "volunteer" && activeTab !== "command" && activeTab !== "evac" && activeTab !== "home" && activeTab !== "roster" && activeTab !== "report" && activeTab !== "team" && (
        <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-trigger-${activeTab}`} className="col-span-full grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Live statistics summary cards */}
          {activeTab === "map" && (
            <div className="col-span-full">
              <StatisticsPanel reports={reports} satellites={satellites} wilayas={wilayas} lang={lang} />
            </div>
          )}

          {/* LEFT MAIN PANELS (Leaflet Map, Guidance, Guides) - Spans 8 columns on desktop */}
          <section className={`lg:col-span-8 space-y-6 ${activeTab === "map" || activeTab === "guides" ? "block" : "hidden md:block"}`}>
            {/* Map Box */}
            {activeTab === "map" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <h2 className="font-bold text-text flex items-center gap-1.5 text-base min-w-0">
                    <Navigation className="h-4 w-4 text-phosphor" />
                    <span>
                      {isArabic
                        ? "الخريطة التفاعلية لرصد حرائق الغابات في شمال إفريقيا"
                        : "Carte interactive de surveillance des feux de forêt en Afrique du Nord"}
                    </span>
                  </h2>
                  {mapClickedCoords && (
                    <Button
                      onClick={onClearMapPin}
                      variant="ghost"
                      size="sm"
                      className="min-h-11 px-2 py-1 text-xs font-bold text-danger-text hover:text-danger"
                    >
                      {isArabic ? "إلغاء التثبيت" : "Réinitialiser l'épingle"}
                    </Button>
                  )}
                </div>

                <Suspense fallback={<PanelFallback isArabic={isArabic} labelAr="الخريطة" labelFr="la carte" />}>
                  <InteractiveMap
                    reports={reports}
                    satellites={satellites}
                    onMapClick={onMapClick}
                    onConfirmReport={onConfirmReport}
                    selectedReportId={selectedReportId}
                    selectionVersion={reportSelectionVersion}
                    lang={lang}
                  />
                </Suspense>
              </div>
            )}

            {/* Active Community Reports Feed */}
            {activeTab === "map" && (
              <Card variant="elevated" className="rounded-card border-border/5 bg-panel/50 p-5 ">
                {(reportsHealth.lastSuccess && (!reportsHealth.lastAttemptOk || syncState === "stale" || syncState === "offline")) && (
                  <div
                    role="status"
                    className="mb-3 rounded-control border-amber/30 bg-amber/20 px-3 py-2 text-xs font-bold text-amber"
                  >
                    {isArabic ? "آخر بيانات البلاغات المتاحة قد تكون قديمة - تحقق من وقت آخر مزامنة." : "Les derniers signalements disponibles peuvent être anciens - vérifiez la dernière synchronisation."}
                  </div>
                )}
                <h3 className="font-bold text-base text-text mb-3 flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-amber" />
                  <span>{isArabic ? "سجل البلاغات الميدانية الأخيرة" : "Flux des signalements citoyens récents"}</span>
                </h3>

                <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                  {reports.length === 0 ? (
                    <div className="text-center py-8 text-xs text-muted">
                      {isArabic ? "لا توجد بلاغات مرسلة حالياً في السجل." : "Aucun signalement dans le flux."}
                    </div>
                  ) : (
                    reports.map((rep) => (
                      <Button
                        variant="ghost"
                        size="sm"
                        key={rep.id}
                        onClick={() => onSelectReport(rep.id)}
                        aria-pressed={selectedReportId === rep.id}
                        className={`w-full min-h-11 text-start bg-page/40 hover:bg-page/60 p-3.5 rounded-control border transition-colors cursor-pointer flex flex-col md:flex-row gap-3 items-start md:items-center justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger ${
                          selectedReportId === rep.id ? "border-danger bg-panel " : "border-border/5"
                        }`}
                      >
                        <div className="flex gap-3 items-start">
                          {rep.hasImage && rep.id === selectedReportId ? (
                            <img loading="lazy" src={`/api/reports/${encodeURIComponent(rep.id)}/image`} className="w-16 h-12 object-cover rounded border border-border/5 mt-1" alt={isArabic ? `صورة بلاغ: ${rep.locationName}` : `Photo du signalement : ${rep.locationName}`} referrerPolicy="no-referrer" />
                          ) : (
                            <div className="w-16 h-12 bg-page/40 rounded border border-border/5 flex items-center justify-center text-xs text-muted">
                              <Flame className="h-5 w-5 text-danger" aria-hidden="true" />
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-bold text-xs text-text">{rep.locationName}</p>
                              {rep.status === "verified" && rep.reporterType === "official" && (
                                <Badge variant="role" tone="warning" className="bg-amber/10 border-amber/30 text-amber text-xs px-1.5 py-0.5 rounded font-black">
                                  <Shield className="h-4 w-4" aria-hidden="true" />{isArabic ? "جهة رسمية" : "Officiel"}
                                </Badge>
                              )}
                              {rep.status === "verified" && rep.reporterType === "volunteer" && (
                                <Badge variant="role" tone="success" className="bg-phosphor/10 border-phosphor/30 text-phosphor text-xs px-1.5 py-0.5 rounded font-bold">
                                  <HeartHandshake className="h-4 w-4" aria-hidden="true" />{isArabic ? "متطوع" : "Bénévole"}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted mt-0.5">{rep.wilaya} | {new Date(rep.timestamp).toLocaleTimeString(isArabic ? "ar-DZ" : "fr-DZ")}</p>
                            <p className="text-xs text-text mt-1 line-clamp-1 ">{rep.description}</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 self-end md:self-auto mt-2 md:mt-0">
                          {rep.clusterSize && rep.clusterSize > 1 && (
                            <Badge variant="coverage" tone="warning" className="bg-amber/10 text-amber border-amber/20 text-xs px-2 py-0.5 rounded-control font-bold">
                              <MapPin className="h-4 w-4" aria-hidden="true" />{isArabic ? `بؤرة مشتركة (${rep.clusterSize})` : `Cluster (${rep.clusterSize})`}
                            </Badge>
                          )}
                          {rep.aiVerification && (
                            <Badge variant="status" tone="success" className="bg-panel text-phosphor border border-phosphor/20 text-xs px-2 py-0.5 rounded-control font-bold">
                              <Cpu className="h-4 w-4" aria-hidden="true" />{isArabic ? "فحص ذكاء اصطناعي" : "Analyse IA"}
                            </Badge>
                          )}
                          <Badge variant="status" tone="neutral" className="bg-page/50 text-muted border border-border/5 text-xs px-2 py-0.5 rounded font-mono font-semibold">
                            {isArabic ? `تأكيدات: ${rep.consensusCount}` : `Confirmations: ${rep.consensusCount}`}
                          </Badge>
                        </div>
                      </Button>
                    ))
                  )}
                </div>
              </Card>
            )}

            {/* Guides Section */}
            {activeTab === "guides" && (
              <div>
                <SafetyGuides lang={lang} />
              </div>
            )}
          </section>

          {/* RIGHT SIDEBAR PANEL */}
          <section className="lg:col-span-4 space-y-6">
            {/* Wilayas Statuses List: desktop sidebar only - keeps the mobile
                map tab focused on the map instead of piling up four layers */}
            <div className="hidden md:block">
              <WilayaList wilayas={wilayas} lang={lang} />
            </div>

            {/* v1.0.4: the AI Copilot sidebar mount was REMOVED (owner decision)
                - the emergency sidebar now leads with live wilaya status and
                the emergency call card. The server /api/ai/guidance route is
                untouched and can serve future programmatic callers. */}

            {/* Printable Emergency Call Card */}
            <EmergencyContactsCard isArabic={isArabic} />
          </section>
        </div>
      )}
    </main></div>
  );
}
