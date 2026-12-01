import { lazy, Suspense } from "react";
import { Navigation, MessageSquare } from "lucide-react";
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
  <div role="status" aria-live="polite" className="col-span-12 flex items-center justify-center py-24 text-sm font-bold text-subtle">
    ⏳ {isArabic ? `جارٍ تحميل ${labelAr}...` : `Chargement de ${labelFr}...`}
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
  mapClickedCoords: GeoPoint | null;
  selectedReportId: string | null;
  reportSelectionVersion?: number;
  privilegedTabVisible: boolean;
  rosterVisible: boolean;
  syncState: SyncState;
  reportsHealth: DatasetHealth;
  onMapClick: (lat: number, lng: number) => void;
  onConfirmReport: (id: string) => Promise<boolean>;
  onCreateReport: (payload: any) => Promise<unknown>;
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
    <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 items-start gap-6 bg-page px-4 py-5 text-foreground md:px-8 lg:grid-cols-12">
      {satellitesPartial && (
        <Card
          role="status"
          variant="status"
          className="col-span-full rounded-control border-amber-500/30 bg-amber-950/20 px-3 py-2 text-sm text-amber-300"
        >
          {isArabic ? "بيانات الأقمار جزئية حالياً — تُعرض رصدات المصدر المتاح فقط." : "Données satellites partielles — seules les détections de la source disponible sont affichées."}
        </Card>
      )}
      {/* Simple Emergency-First Home Screen */}
      {activeTab === "home" && (
        <div id="panel-home" role="tabpanel" aria-labelledby="tab-trigger-home" className="col-span-12 animate-fadeIn">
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
        <div id="panel-radar" role="tabpanel" aria-labelledby="tab-trigger-radar" className="col-span-12">
          <EvacuationRadar reports={reports} satellites={satellites} userLocation={userLocation} lang={lang} />
        </div>
      )}

      {/* Admin Moderation Panel View */}
      {/* AdminPanel owns its login/session gate; keep this route reachable for unauthenticated login. */}
      {activeTab === "admin" && (
        <div id="panel-admin" role="tabpanel" aria-labelledby="tab-trigger-admin" className="col-span-12">
          <Suspense fallback={<PanelFallback isArabic={isArabic} labelAr="لوحة المشرف" labelFr="espace admin" />}>
            <AdminPanel reports={reports} onRefresh={onRefresh} lang={lang} />
          </Suspense>
        </div>
      )}

      {/* Volunteer Registration full page */}
      {activeTab === "volunteer" && (
        <div id="panel-volunteer" role="tabpanel" aria-labelledby="tab-trigger-volunteer" className="col-span-12 max-w-2xl mx-auto">
          <VolunteerRegistration lang={lang} />
        </div>
      )}

      {/* Team member panel (Phase 2): join by code, GPS heartbeat, mission state */}
      <div id="panel-team" role="tabpanel" aria-labelledby="tab-trigger-team" hidden={activeTab !== "team"} className="col-span-12 animate-fadeIn">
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
        <div id="panel-roster" role="tabpanel" aria-labelledby="tab-trigger-roster" className="col-span-12 animate-fadeIn">
          <Suspense fallback={<PanelFallback isArabic={isArabic} labelAr="جدول المناوبة" labelFr="tableau de garde" />}>
            <RosterBoard lang={lang} />
          </Suspense>
        </div>
      )}

      {/* Safe Evacuation View */}
      {activeTab === "evac" && (
        <div id="panel-evac" role="tabpanel" aria-labelledby="tab-trigger-evac" className="col-span-12 animate-fadeIn">
          <SafeEvacuation lang={lang} userLocation={userLocation} reports={reports} satellites={satellites} />
        </div>
      )}

      {/* Report is a focused full-width workflow, not a sidebar widget. */}
      {activeTab === "report" && (
        <div id="panel-report" role="tabpanel" aria-labelledby="tab-trigger-report" className="col-span-12 max-w-3xl mx-auto w-full animate-fadeIn">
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
                  <h2 className="font-bold text-slate-100 flex items-center gap-1.5 text-base min-w-0">
                    <Navigation className="h-4 w-4 text-red-500 animate-bounce" />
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
                      className="min-h-0 px-2 py-1 text-xs font-bold text-danger-text hover:text-red-300"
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
              <Card variant="elevated" className="rounded-card border-white/5 bg-zinc-900/50 p-5 shadow-[0_4px_25px_rgba(0,0,0,0.5)]">
                {(reportsHealth.lastSuccess && (!reportsHealth.lastAttemptOk || syncState === "stale" || syncState === "offline")) && (
                  <Card
                    role="status"
                    variant="status"
                    className="mb-3 rounded-control border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[10px] font-bold text-amber-300"
                  >
                    {isArabic ? "آخر بيانات البلاغات المتاحة قد تكون قديمة — تحقق من وقت آخر مزامنة." : "Les derniers signalements disponibles peuvent être anciens — vérifiez la dernière synchronisation."}
                  </Card>
                )}
                <h3 className="font-bold text-base text-slate-100 mb-3 flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-orange-500" />
                  <span>{isArabic ? "سجل البلاغات الميدانية الأخيرة" : "Flux des signalements citoyens récents"}</span>
                </h3>

                <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                  {reports.length === 0 ? (
                    <div className="text-center py-8 text-xs text-gray-400">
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
                        className={`w-full min-h-0 text-start bg-black/40 hover:bg-black/60 p-3.5 rounded-lg border transition-all cursor-pointer flex flex-col md:flex-row gap-3 items-start md:items-center justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${
                          selectedReportId === rep.id ? "border-red-600 bg-red-950/10 shadow-[0_0_15px_rgba(220,38,38,0.15)]" : "border-white/5"
                        }`}
                      >
                        <div className="flex gap-3 items-start">
                          {rep.hasImage && rep.id === selectedReportId ? (
                            <img loading="lazy" src={`/api/reports/${encodeURIComponent(rep.id)}/image`} className="w-16 h-12 object-cover rounded border border-white/5 mt-1" alt={isArabic ? `صورة بلاغ: ${rep.locationName}` : `Photo du signalement : ${rep.locationName}`} referrerPolicy="no-referrer" />
                          ) : (
                            <div className="w-16 h-12 bg-black/40 rounded border border-white/5 flex items-center justify-center text-xs text-slate-400">
                              🔥
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-bold text-xs text-slate-200">{rep.locationName}</p>
                              {rep.status === "verified" && rep.reporterType === "official" && (
                                <Badge variant="role" tone="warning" className="bg-amber-500/10 border-amber-500/30 text-amber-400 text-[9px] px-1.5 py-0.5 rounded font-black">
                                  🛡️ {isArabic ? "جهة رسمية" : "Officiel"}
                                </Badge>
                              )}
                              {rep.status === "verified" && rep.reporterType === "volunteer" && (
                                <Badge variant="role" tone="success" className="bg-emerald-500/10 border-emerald-500/30 text-emerald-400 text-[9px] px-1.5 py-0.5 rounded font-bold">
                                  💚 {isArabic ? "متطوع" : "Bénévole"}
                                </Badge>
                              )}
                            </div>
                            <p className="text-[10px] text-gray-400 mt-0.5">{rep.wilaya} | {new Date(rep.timestamp).toLocaleTimeString(isArabic ? "ar-DZ" : "fr-DZ")}</p>
                            <p className="text-[11px] text-gray-300 mt-1 line-clamp-1 italic">{rep.description}</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 self-end md:self-auto mt-2 md:mt-0">
                          {rep.clusterSize && rep.clusterSize > 1 && (
                            <Badge variant="coverage" tone="warning" className="bg-orange-500/10 text-orange-400 border-orange-500/20 text-[9px] px-2 py-0.5 rounded-full font-bold">
                              📍 {isArabic ? `بؤرة مشتركة (${rep.clusterSize})` : `Cluster (${rep.clusterSize})`}
                            </Badge>
                          )}
                          {rep.aiVerification && (
                            <Badge variant="status" tone="success" className="bg-emerald-950 text-emerald-400 border border-emerald-500/20 text-[9px] px-2 py-0.5 rounded-full font-bold">
                              🤖 {isArabic ? "فحص ذكاء اصطناعي" : "Analyse IA"}
                            </Badge>
                          )}
                          <Badge variant="status" tone="neutral" className="bg-black/50 text-gray-400 border border-white/5 text-[10px] px-2 py-0.5 rounded font-mono font-semibold">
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
            {/* Wilayas Statuses List: desktop sidebar only — keeps the mobile
                map tab focused on the map instead of piling up four layers */}
            <div className="hidden md:block">
              <WilayaList wilayas={wilayas} lang={lang} />
            </div>

            {/* v1.0.4: the AI Copilot sidebar mount was REMOVED (owner decision)
                — the emergency sidebar now leads with live wilaya status and
                the emergency call card. The server /api/ai/guidance route is
                untouched and can serve future programmatic callers. */}

            {/* Printable Emergency Call Card */}
            <EmergencyContactsCard isArabic={isArabic} />
          </section>
        </div>
      )}
    </main>
  );
}
