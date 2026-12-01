import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Badge } from "./ui/Badge";
import { useState } from "react";
import {
  ShieldAlert,
  Flame,
  MapPin,
  BookOpen,
  Phone,
  HeartHandshake,
  AlertTriangle,
  Navigation,
  Sparkles,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Crown,
  Layers,
  Shield
} from "lucide-react";
import { Language, Report, SatelliteHotspot } from "../types";
import { getNearestActiveThreat } from "../utils/threats";
import { SyncState } from "../utils/datasetHealth";
import { EMERGENCY_CONTACTS, formatDistanceKm } from "../utils/emergency";

interface HomeHubProps {
  onNavigate: (tab: "home" | "map" | "report" | "guides" | "radar" | "admin" | "volunteer" | "command" | "evac") => void;
  onTriggerSOS: () => void;
  lang: Language;
  reportsCount: number;
  sosCount: number;
  reports?: Report[];
  satellites?: SatelliteHotspot[];
  userLocation?: { lat: number; lng: number } | null;
  showAdminEntries?: boolean;
  syncState: SyncState;
}

export default function HomeHub({ onNavigate, onTriggerSOS, lang, reportsCount, sosCount, reports = [], satellites = [], userLocation, showAdminEntries = false, syncState }: HomeHubProps) {
  const isArabic = lang === "ar";
  const [showAllServices, setShowAllServices] = useState(false);

  // One shared definition of "nearby danger": clustered citizen reports
  // Fresh (pending/verified) reports + fresh satellite hotspots >= 70%, deduped by fire cluster.
  const nearbyAnalysis = userLocation
    ? getNearestActiveThreat({
        lat: userLocation.lat,
        lng: userLocation.lng,
        reports,
        satellites,
      })
    : null;
  // Emergency mode means *multiple distinct fires* (clusters), not multiple
  // reports of the same fire.
  const emergencyMode = !!nearbyAnalysis && nearbyAnalysis.nearbyVerifiedIncidents >= 2;
  const nearestReport = nearbyAnalysis?.nearest?.kind === "report"
    ? reports.find((r) => r.id === nearbyAnalysis!.nearest!.reportId) || null
    : null;
  const nearestReportKm = nearbyAnalysis?.nearest?.kind === "report"
    ? nearbyAnalysis.nearest.distanceKm
    : null;
  const nearestSatelliteKm = nearbyAnalysis?.nearest?.kind === "satellite"
    ? nearbyAnalysis.nearest.distanceKm
    : null;

  const secondaryServices = [
    {
      id: "map" as const,
      titleAr: syncState === "live" ? "المرصد والخريطة التفاعلية المحدثة" : "المرصد والخريطة التفاعلية",
      titleFr: syncState === "live" ? "Carte interactive actualisée" : "Carte interactive & observatoire",
      descAr: syncState === "live"
        ? "تصفح مصادر الخطر المحدثة من الأقمار الصناعية والبلاغات الميدانية"
        : "تصفح مصادر المرصد مع حالة التحديث الموضحة في الأعلى",
      descFr: syncState === "live"
        ? "Visualisez les sources actualisées, données satellites et signalements"
        : "Visualisez les sources de l'observatoire avec leur état de mise à jour",
      color: "border-border/20 hover:border-border/40 text-phosphor bg-panel/20",
      icon: <MapPin className="h-6 w-6 text-phosphor" />
    },
    {
      id: "evac" as const,
      titleAr: "تقدير مسار الإخلاء",
      titleFr: "Estimation d'itinéraire d'évacuation",
      descAr: "اعرض مسار القيادة والمسافة، مع تنبيه قرب الحرائق المعروفة",
      descFr: "Consultez un itinéraire routier estimé et les alertes de proximité des feux connus",
      color: "border-amber/20 hover:border-amber/40 text-amber bg-amber/20",
      icon: <Navigation className="h-6 w-6 text-amber" />
    },
    {
      id: "guides" as const,
      titleAr: "دليل الإسعافات وتوجيهات النجاة",
      titleFr: "Guides de Survie & Secourisme",
      descAr: "كيف تتصرف إذا حاصرتك النيران أو واجهت دخاناً كثيفاً؟",
      descFr: "Que faire en cas d'encerclement par le feu ou fumées ?",
      color: "border-border/20 hover:border-border/40 text-muted bg-panel/20",
      icon: <BookOpen className="h-6 w-6 text-muted" />
    },
    // v1.0.4: the "مساعد الطوارئ بالذكاء الاصطناعي" card was REMOVED
    // (owner decision) - the home hub now advertises only actionable
    // emergency tools.
    {
      id: "command" as const,
      titleAr: "غرفة القيادة المركزية وتتبع الفرق",
      titleFr: "Commandement Central & Suivi",
      descAr: "رصد وتتبع الفرق الميدانية وتنسيق عمليات الإجلاء الوطنية",
      descFr: "Suivi des équipes de terrain et coordination des secours",
      color: "border-amber/20 hover:border-amber/40 text-amber bg-amber/20",
      icon: <Crown className="h-6 w-6 text-amber " />
    },
    {
      id: "admin" as const,
      titleAr: "لوحة تحكم المشرف والأرشيف",
      titleFr: "Espace Admin & Archives",
      descAr: "إدارة البلاغات ومراجعة أجهزة الاستغاثة وأرشيف الحوادث",
      descFr: "Gestion des signalements, SOS et registre d'archives",
      color: "border-phosphor/20 hover:border-phosphor/40 text-phosphor bg-phosphor/20",
      icon: <Shield className="h-6 w-6 text-phosphor" />
    }
  ].filter((entry) =>
    !showAdminEntries &&
    (entry.id === "admin" || entry.id === "command") ? false : true
  );

  return (
    <div className="w-full space-y-4  max-w-4xl mx-auto px-2" dir={isArabic ? "rtl" : "ltr"}>

      {/* Emergency Mode Banner: 2+ distinct fire clusters within 10km */}
      {emergencyMode && userLocation && (
        <Card className="border border-danger bg-panel p-4 md:p-5">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div>
                <h3 className="text-lg md:text-xl font-black text-text">
                  {isArabic ? "حالة طوارئ قصوى! بلاغات حريق موثقة متعددة قريبة منك" : "Urgence maximale ! Signalements de feux vérifiés à proximité"}
                </h3>
                <p className="text-sm text-text leading-relaxed">
                  {isArabic
                    ? `${nearbyAnalysis!.nearbyVerifiedIncidents} بلاغات حريق موثقة ضمن محيط 10 كم من موقعك${nearestReport ? ` - أقربها: ${nearestReport.locationName} (${formatDistanceKm(nearestReportKm, true)})` : ""}. تابع حالة البيانات في الأعلى والتزم بتعليمات السلطات المحلية، وأبلغ فوراً عن أي تغيّر في الوضع.`
                    : `${nearbyAnalysis!.nearbyVerifiedIncidents} signalement(s) vérifié(s) dans un rayon de 10 km${nearestReport ? ` - le plus proche : ${nearestReport.locationName} (${formatDistanceKm(nearestReportKm, false)})` : ""}. Vérifiez l'état des données ci-dessus et suivez les consignes des autorités.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button variant="ghost"
                type="button"
                onClick={() => onNavigate("evac")}
                className="min-h-11 px-4 py-2 bg-elevated text-danger rounded-control text-sm font-semibold transition-colors hover:bg-hover"
              >
                {isArabic ? "مسارات النجاة الآن" : "Itinéraires de secours"}
              </Button>
              <Button variant="ghost"
                type="button"
                onClick={onTriggerSOS}
                className="min-h-11 px-4 py-2 bg-danger text-on-danger rounded-control text-sm font-semibold transition-colors hover:bg-danger"
              >
                {isArabic ? "طلب نجدة فوري" : "SOS immédiat"}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Reassurance Header */}
      <Card className="border border-border bg-elevated p-4 text-start md:p-5">

        <h2 className="text-xl md:text-3xl font-black text-text leading-normal">
          {isArabic
            ? "بوابة الطوارئ والاستجابة السريعة للكوارث"
            : "Portail d'Urgence et de Secours Rapide"}
        </h2>
        <p className="text-sm text-muted max-w-xl mx-auto leading-relaxed">
          {isArabic
            ? "اختر الخيار المناسب لحالتك مباشرة: تبليغ، استغاثة طارئة، تطوع، أو تصفح خدمات المنصة."
            : "Sélectionnez directement votre option : Signalement, SOS Urgence, Bénévolat ou Autres Services."}
        </p>

        {/* Live Counters */}
        <div className="flex items-center justify-center gap-3 flex-wrap pt-1">
          <Badge tone="neutral" className="border-0 bg-transparent p-0 text-xs text-muted">

            <span>{isArabic ? `${sosCount} استغاثة نشطة` : `${sosCount} SOS Actif(s)`}</span>
          </Badge>
          <Badge tone="neutral" className="border-0 bg-transparent p-0 text-xs text-muted">

            <span>{isArabic ? `${reportsCount} بلاغ مسجّل` : `${reportsCount} Signalements enregistrés`}</span>
          </Badge>
        </div>
      </Card>

      {/* THE 4 PRIMARY BUTTONS IN EXACT ORDER REQUESTED */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">

        {/* BUTTON 1: REPORT AN INCIDENT (تبليغ عن خطر أو حريق) */}
        <Button variant="ghost"
          type="button"
          onClick={() => onNavigate("report")}
          className="group h-auto min-h-24 items-center justify-start gap-3 whitespace-normal rounded-control border border-phosphor bg-panel p-4 text-start transition-colors hover:bg-hover"
        >
          <Flame className="h-6 w-6 shrink-0 text-phosphor" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <h3 className="break-words text-lg font-bold text-foreground group-hover:text-amber transition-colors">
              {isArabic ? "1. التبليغ عن حريق أو خطر" : "1. Signaler un Incendie / Danger"}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              {isArabic
                ? "إرسال بلاغ عاجل بصورة وإحداثيات الموقع؛ يُرسل إلى خادم المرصد عند الاتصال ويظهر على الخريطة بعد قبوله ومزامنته."
                : "Envoyez un rapport avec photo et coordonnées GPS ; il est enregistré sur le serveur de l'observatoire et affiché sur la carte."}
            </p>
          </div>

        </Button>

        {/* BUTTON 2: SOS EMERGENCY CALL (النجدة أو استغاثة) */}
        <Button variant="ghost"
          type="button"
          onClick={onTriggerSOS}
          className="group h-auto min-h-24 items-center justify-start gap-3 whitespace-normal rounded-control border border-danger bg-panel p-4 text-start transition-colors hover:bg-hover"
        >
          <ShieldAlert className="h-6 w-6 shrink-0 text-danger" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <h3 className="break-words text-lg font-bold text-foreground group-hover:text-danger transition-colors">
              {isArabic ? "2. النجدة أو استغاثة طارئة" : "2. Appel au Secours / SOS"}
            </h3>
            <span className="sr-only">
              {isArabic
                ? "أنا محاصر بالنيران أو الدخان! طلب النجدة الفوري بموقعك الجغرافي لفرق الإنقاذ."
                : "Demandez une aide d'urgence immédiate avec localisation pour les équipes de secours."}
            </span>
          </div>

        </Button>

        {/* BUTTON 3: VOLUNTEER REGISTRATION (سجل كمتطوع للمساعدة) */}
        <Button variant="ghost"
          type="button"
          onClick={() => onNavigate("volunteer")}
          className="group h-auto min-h-24 items-center justify-start gap-3 whitespace-normal rounded-control border border-control-border bg-panel p-4 text-start transition-colors hover:bg-hover"
        >
          <HeartHandshake className="h-6 w-6 shrink-0 text-muted" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <h3 className="break-words text-lg font-bold text-foreground group-hover:text-phosphor transition-colors">
              {isArabic ? "3. سجّل كمتطوع ومدّ يد العون" : "3. Devenez Bénévole"}
            </h3>
            <span className="sr-only">
              {isArabic
                ? "انضم لفرق الإغاثة الميدانية لتقديم المساعدات والأدوية والمؤن للمتضررين من الحرائق."
                : "Rejoignez les équipes de secours et apportez aide et dons aux sinistrés."}
            </span>
          </div>

        </Button>

        {/* BUTTON 4: ALL OTHER PLATFORM SERVICES (باقي الأشياء والخدمات) */}
        <Button variant="ghost"
          type="button"
          onClick={() => {
            setShowAllServices(true);
            const el = document.getElementById("all-services-section");
            if (el) el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
          }}
          className="group h-auto min-h-24 items-center justify-start gap-3 whitespace-normal rounded-control border border-control-border bg-panel p-4 text-start transition-colors hover:bg-hover"
        >
          <LayoutGrid className="h-6 w-6 shrink-0 text-muted" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <h3 className="break-words text-lg font-bold text-foreground group-hover:text-phosphor transition-colors">
              {isArabic ? "4. باقي الأشياء والخدمات" : "4. Tous les Autres Services"}
            </h3>
            <span className="sr-only">
              {isArabic
                ? (syncState === "live" ? "تصفح الخريطة المحدثة، مسارات الإخلاء، دليل النجاة وحالة التحديث في الأعلى." : "تصفح الخريطة، مسارات الإخلاء، دليل النجاة وحالة التحديث في الأعلى.")
                : "Consultez la carte, les routes d'évacuation, le guide de survie et l'état de synchronisation."}
            </span>
          </div>

        </Button>

      </div>

      {/* QUICK DIRECT DIAL CARD */}
      <Card className="border border-border bg-elevated p-4 md:p-5">
        <h4 className="font-extrabold text-sm text-text text-center mb-3 flex items-center justify-center gap-2">
          <Phone className="h-4 w-4 text-muted" />
          <span>{isArabic ? "الاتصال المباشر بأرقام النجدة الرسمية لكل دولة" : "Numéros d'urgence officiels par pays"}</span>
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-w-3xl mx-auto">
          {EMERGENCY_CONTACTS.map((c) => (
            <a key={`${c.countryFr}-${c.phone}`}
              href={`tel:${c.phone}`}
              className="flex min-h-14 min-w-0 items-center justify-between gap-3 rounded-control border border-control-border bg-elevated p-3 text-text transition-colors hover:bg-hover"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Phone className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
                <div className="min-w-0 text-start">
                  <p className="text-xs font-bold text-foreground">
                    {isArabic ? c.labelAr : c.labelFr} - {isArabic ? c.countryAr : c.countryFr}
                  </p>
                  <p className="text-xs text-muted">{isArabic ? c.noteAr : c.noteFr}</p>
                </div>
              </div>
              <span className="shrink-0 font-mono text-base text-text">{c.phone}</span>
            </a>
          ))}
        </div>
      </Card>

      {/* SECTION 4 EXPANDABLE LIST: ALL PLATFORM SERVICES */}
      <div id="all-services-section" className="pt-2 text-start space-y-4">
        <Button variant="ghost"
          type="button"
          aria-expanded={showAllServices}
          aria-controls="home-services-list"
          onClick={() => setShowAllServices(!showAllServices)}
          className="inline-flex w-full min-h-11 min-w-0 items-center gap-2 rounded-control border border-control-border bg-elevated px-4 text-start text-sm font-semibold text-text transition-colors hover:bg-hover"
        >
          <LayoutGrid className="h-4 w-4 text-phosphor" />
          <span>
            {showAllServices
              ? (isArabic ? "إخفاء القائمة التفصيلية للخدمات" : "Masquer la liste des services")
              : (isArabic ? "عرض تفاصيل باقي خدمات المنصة (الخريطة، الراديو، الإخلاء، الذكاء الاصطناعي...)" : "Afficher tous les outils et services de la plateforme")}
          </span>
          {showAllServices ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>

        {showAllServices && (
          <div id="home-services-list" className="grid grid-cols-1 md:grid-cols-2 gap-3 text-start pt-2">
            {secondaryServices.map((act) => (
              <Button variant="ghost"
                key={act.id}
                onClick={() => onNavigate(act.id)}
                className="h-auto min-h-16 whitespace-normal justify-start flex items-start p-3 border border-control-border bg-elevated text-start transition-colors hover:bg-hover"
              >
                <div className="shrink-0 text-muted">
                  {act.icon}
                </div>
                <div className="mx-3 space-y-0.5">
                  <h4 className="text-xs font-extrabold text-foreground flex items-center gap-1 leading-tight">
                    <span>{isArabic ? act.titleAr : act.titleFr}</span>
                  </h4>
                  <p className="text-xs text-muted leading-normal">
                    {isArabic ? act.descAr : act.descFr}
                  </p>
                </div>
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* Solidarity Message Footer */}
      <div className="sr-only text-xs text-muted py-2 max-w-md mx-auto leading-normal">
        <p className="">
          {isArabic
            ? "«إنقاذ الأرواح يبدأ بوعيك وتبليغك السريع. أنت لست وحدك، جميعاً متضامنون لحماية أهالينا.»"
            : "« Sauver des vies commence par votre réactivité. Ensemble, solidaires pour nos familles. »"}
        </p>
      </div>

    </div>
  );
}


