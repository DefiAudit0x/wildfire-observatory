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
      color: "border-sky-500/20 hover:border-sky-500/40 text-sky-400 bg-sky-950/20",
      icon: <MapPin className="h-6 w-6 text-sky-400" />
    },
    {
      id: "evac" as const,
      titleAr: "تقدير مسار الإخلاء",
      titleFr: "Estimation d'itinéraire d'évacuation",
      descAr: "اعرض مسار القيادة والمسافة، مع تنبيه قرب الحرائق المعروفة",
      descFr: "Consultez un itinéraire routier estimé et les alertes de proximité des feux connus",
      color: "border-amber-500/20 hover:border-amber-500/40 text-amber-400 bg-amber-950/20",
      icon: <Navigation className="h-6 w-6 text-amber-500" />
    },
    {
      id: "guides" as const,
      titleAr: "دليل الإسعافات وتوجيهات النجاة",
      titleFr: "Guides de Survie & Secourisme",
      descAr: "كيف تتصرف إذا حاصرتك النيران أو واجهت دخاناً كثيفاً؟",
      descFr: "Que faire en cas d'encerclement par le feu ou fumées ?",
      color: "border-purple-500/20 hover:border-purple-500/40 text-purple-400 bg-purple-950/20",
      icon: <BookOpen className="h-6 w-6 text-purple-400" />
    },
    // v1.0.4: the "مساعد الطوارئ بالذكاء الاصطناعي" card was REMOVED
    // (owner decision) — the home hub now advertises only actionable
    // emergency tools.
    {
      id: "command" as const,
      titleAr: "غرفة القيادة المركزية وتتبع الفرق",
      titleFr: "Commandement Central & Suivi",
      descAr: "رصد وتتبع الفرق الميدانية وتنسيق عمليات الإجلاء الوطنية",
      descFr: "Suivi des équipes de terrain et coordination des secours",
      color: "border-amber-500/20 hover:border-amber-500/40 text-amber-300 bg-amber-950/20",
      icon: <Crown className="h-6 w-6 text-amber-400 animate-pulse" />
    },
    {
      id: "admin" as const,
      titleAr: "لوحة تحكم المشرف والأرشيف",
      titleFr: "Espace Admin & Archives",
      descAr: "إدارة البلاغات ومراجعة أجهزة الاستغاثة وأرشيف الحوادث",
      descFr: "Gestion des signalements, SOS et registre d'archives",
      color: "border-emerald-500/20 hover:border-emerald-500/40 text-emerald-400 bg-emerald-950/20",
      icon: <Shield className="h-6 w-6 text-emerald-400" />
    }
  ].filter((entry) =>
    !showAdminEntries &&
    (entry.id === "admin" || entry.id === "command") ? false : true
  );

  return (
    <div className="w-full space-y-6 animate-fadeIn max-w-4xl mx-auto px-2" dir={isArabic ? "rtl" : "ltr"}>

      {/* Emergency Mode Banner: 2+ distinct fire clusters within 10km */}
      {emergencyMode && userLocation && (
        <Card className="relative overflow-hidden bg-red-950/90 border-2 border-red-500 rounded-2xl p-4 md:p-5 shadow-[0_0_40px_rgba(239,68,68,0.35)]">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-3xl">🚨</span>
              <div>
                <h3 className="text-lg md:text-xl font-black text-white">
                  {isArabic ? "⚠️ حالة طوارئ قصوى! بلاغات حريق موثقة متعددة قريبة منك" : "⚠️ Urgence maximale ! Signalements de feux vérifiés à proximité"}
                </h3>
                <p className="text-xs text-red-200 leading-relaxed">
                  {isArabic
                    ? `${nearbyAnalysis!.nearbyVerifiedIncidents} بلاغات حريق موثقة ضمن محيط 10 كم من موقعك${nearestReport ? ` — أقربها: ${nearestReport.locationName} (${formatDistanceKm(nearestReportKm, true)})` : ""}. تابع حالة البيانات في الأعلى والتزم بتعليمات السلطات المحلية، وأبلغ فوراً عن أي تغيّر في الوضع.`
                    : `${nearbyAnalysis!.nearbyVerifiedIncidents} signalement(s) vérifié(s) dans un rayon de 10 km${nearestReport ? ` — le plus proche : ${nearestReport.locationName} (${formatDistanceKm(nearestReportKm, false)})` : ""}. Vérifiez l'état des données ci-dessus et suivez les consignes des autorités.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button variant="ghost"
                type="button"
                onClick={() => onNavigate("evac")}
                className="px-4 py-2.5 bg-white text-red-700 rounded-xl text-xs font-black hover:bg-red-50 transition-colors cursor-pointer"
              >
                {isArabic ? "مسارات النجاة الآن" : "Itinéraires de secours"}
              </Button>
              <Button variant="ghost"
                type="button"
                onClick={onTriggerSOS}
                className="px-4 py-2.5 bg-red-600 hover:bg-red-500 border border-red-400 text-white rounded-xl text-xs font-black transition-colors cursor-pointer"
              >
                {isArabic ? "طلب نجدة فوري" : "SOS immédiat"}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Reassurance Header */}
      <Card className="relative overflow-hidden bg-zinc-900/60 border border-white/5 rounded-2xl p-5 md:p-6 text-center space-y-3 shadow-xl">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 h-32 w-32 bg-red-600/10 rounded-full blur-3xl"></div>
        
        <h2 className="text-xl md:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-slate-100 via-slate-200 to-gray-400 tracking-tight leading-normal">
          {isArabic 
            ? "بوابة الطوارئ والاستجابة السريعة للكوارث" 
            : "Portail d'Urgence et de Secours Rapide"}
        </h2>
        <p className="text-xs md:text-sm text-muted max-w-xl mx-auto leading-relaxed">
          {isArabic
            ? "اختر الخيار المناسب لحالتك مباشرة: تبليغ، استغاثة طارئة، تطوع، أو تصفح خدمات المنصة."
            : "Sélectionnez directement votre option : Signalement, SOS Urgence, Bénévolat ou Autres Services."}
        </p>

        {/* Live Counters */}
        <div className="flex items-center justify-center gap-3 flex-wrap pt-1">
          <Badge tone="danger" className="bg-red-500/10 border border-red-500/20 px-3 py-1 rounded-full flex items-center gap-2 text-xs text-red-400 font-bold">
            <span className={`relative flex h-2 w-2 ${syncState === "live" ? "" : "opacity-50"}`}>
              {syncState === "live" && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>}
              <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
            </span>
            <span>{isArabic ? `${sosCount} استغاثة نشطة` : `${sosCount} SOS Actif(s)`}</span>
          </Badge>
          <Badge tone="warning" className="bg-orange-500/10 border border-orange-500/20 px-3 py-1 rounded-full flex items-center gap-2 text-xs text-orange-400 font-bold">
            <span>🔥</span>
            <span>{isArabic ? `${reportsCount} بلاغ مسجّل` : `${reportsCount} Signalements enregistrés`}</span>
          </Badge>
        </div>
      </Card>

      {/* THE 4 PRIMARY BUTTONS IN EXACT ORDER REQUESTED */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        
        {/* BUTTON 1: REPORT AN INCIDENT (تبليغ عن خطر أو حريق) */}
        <Button variant="ghost"
          type="button"
          onClick={() => onNavigate("report")}
          className="h-auto items-stretch gap-0 whitespace-normal relative group p-6 bg-gradient-to-br from-orange-950/80 via-amber-900/40 to-zinc-950 border-2 border-orange-500/50 hover:border-orange-400 rounded-2xl shadow-[0_10px_30px_rgba(249,115,22,0.2)] hover:shadow-[0_15px_40px_rgba(249,115,22,0.35)] transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] text-start flex flex-col justify-between space-y-4 cursor-pointer"
        >
          <div className="flex items-start justify-between">
            <div className="p-3 bg-orange-500/20 rounded-xl border border-orange-500/40">
              <Flame className="h-8 w-8 text-orange-400 animate-pulse" />
            </div>
            <span className="text-[10px] font-black tracking-widest text-orange-400 bg-orange-500/10 px-2.5 py-1 rounded-full uppercase border border-orange-500/20">
              {isArabic ? "1. تبليغ ميداني" : "1. SIGNALEMENT"}
            </span>
          </div>
          <div className="space-y-1">
            <h3 className="text-xl font-black text-foreground group-hover:text-orange-400 transition-colors">
              {isArabic ? "1. التبليغ عن حريق أو خطر" : "1. Signaler un Incendie / Danger"}
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              {isArabic 
                ? "إرسال بلاغ عاجل بصورة وإحداثيات الموقع؛ يُرسل إلى خادم المرصد عند الاتصال ويظهر على الخريطة بعد قبوله ومزامنته."
                : "Envoyez un rapport avec photo et coordonnées GPS ; il est enregistré sur le serveur de l'observatoire et affiché sur la carte."}
            </p>
          </div>
          <div className="pt-2 flex items-center justify-between text-xs font-bold text-orange-400 border-t border-orange-500/20">
            <span>{isArabic ? "اضغط لتقديم بلاغ الآن 🔥" : "Cliquer pour signaler 🔥"}</span>
            <Flame className="h-4 w-4" />
          </div>
        </Button>

        {/* BUTTON 2: SOS EMERGENCY CALL (النجدة أو استغاثة) */}
        <Button variant="ghost"
          type="button"
          onClick={onTriggerSOS}
          className="h-auto items-stretch gap-0 whitespace-normal relative group p-6 bg-gradient-to-br from-red-950/90 via-red-900/50 to-zinc-950 border-2 border-red-500/60 hover:border-red-400 rounded-2xl shadow-[0_10px_30px_rgba(239,68,68,0.25)] hover:shadow-[0_15px_40px_rgba(239,68,68,0.4)] transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] text-start flex flex-col justify-between space-y-4 cursor-pointer"
        >
          <div className="flex items-start justify-between">
            <div className="p-3 bg-red-600/20 rounded-xl border border-red-500/40">
              <ShieldAlert className="h-8 w-8 text-red-400 animate-bounce" />
            </div>
            <span className="text-[10px] font-black tracking-widest text-red-400 bg-red-500/10 px-2.5 py-1 rounded-full uppercase border border-red-500/20">
              {isArabic ? "2. طارئ جداً SOS" : "2. URGENT SOS"}
            </span>
          </div>
          <div className="space-y-1">
            <h3 className="text-xl font-black text-foreground group-hover:text-red-400 transition-colors">
              {isArabic ? "2. النجدة أو استغاثة طارئة" : "2. Appel au Secours / SOS"}
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              {isArabic 
                ? "أنا محاصر بالنيران أو الدخان! طلب النجدة الفوري بموقعك الجغرافي لفرق الإنقاذ."
                : "Demandez une aide d'urgence immédiate avec localisation pour les équipes de secours."}
            </p>
          </div>
          <div className="pt-2 flex items-center justify-between text-xs font-bold text-red-400 border-t border-red-500/20">
            <span>{isArabic ? "طلب النجدة والإغاثة الفورية 🚨" : "Demander du secours immédiat 🚨"}</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
        </Button>

        {/* BUTTON 3: VOLUNTEER REGISTRATION (سجل كمتطوع للمساعدة) */}
        <Button variant="ghost"
          type="button"
          onClick={() => onNavigate("volunteer")}
          className="h-auto items-stretch gap-0 whitespace-normal relative group p-6 bg-gradient-to-br from-teal-950/80 via-emerald-900/40 to-zinc-950 border-2 border-teal-500/50 hover:border-teal-400 rounded-2xl shadow-[0_10px_30px_rgba(20,184,166,0.2)] hover:shadow-[0_15px_40px_rgba(20,184,166,0.35)] transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] text-start flex flex-col justify-between space-y-4 cursor-pointer"
        >
          <div className="flex items-start justify-between">
            <div className="p-3 bg-teal-500/20 rounded-xl border border-teal-500/40">
              <HeartHandshake className="h-8 w-8 text-teal-400 animate-pulse" />
            </div>
            <span className="text-[10px] font-black tracking-widest text-teal-400 bg-teal-500/10 px-2.5 py-1 rounded-full uppercase border border-teal-500/20">
              {isArabic ? "3. التطوع" : "3. BÉNÉVOLAT"}
            </span>
          </div>
          <div className="space-y-1">
            <h3 className="text-xl font-black text-foreground group-hover:text-teal-400 transition-colors">
              {isArabic ? "3. سجّل كمتطوع ومدّ يد العون" : "3. Devenez Bénévole"}
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              {isArabic 
                ? "انضم لفرق الإغاثة الميدانية لتقديم المساعدات والأدوية والمؤن للمتضررين من الحرائق."
                : "Rejoignez les équipes de secours et apportez aide et dons aux sinistrés."}
            </p>
          </div>
          <div className="pt-2 flex items-center justify-between text-xs font-bold text-teal-400 border-t border-teal-500/20">
            <span>{isArabic ? "التسجيل كمتطوع الآن 🤝" : "S'inscrire comme bénévole 🤝"}</span>
            <HeartHandshake className="h-4 w-4" />
          </div>
        </Button>

        {/* BUTTON 4: ALL OTHER PLATFORM SERVICES (باقي الأشياء والخدمات) */}
        <Button variant="ghost"
          type="button"
          onClick={() => {
            setShowAllServices(true);
            const el = document.getElementById("all-services-section");
            if (el) el.scrollIntoView({ behavior: "smooth" });
          }}
          className="h-auto items-stretch gap-0 whitespace-normal relative group p-6 bg-gradient-to-br from-sky-950/80 via-blue-900/40 to-zinc-950 border-2 border-sky-500/50 hover:border-sky-400 rounded-2xl shadow-[0_10px_30px_rgba(14,165,233,0.2)] hover:shadow-[0_15px_40px_rgba(14,165,233,0.35)] transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] text-start flex flex-col justify-between space-y-4 cursor-pointer"
        >
          <div className="flex items-start justify-between">
            <div className="p-3 bg-sky-500/20 rounded-xl border border-sky-500/40">
              <LayoutGrid className="h-8 w-8 text-sky-400" />
            </div>
            <span className="text-[10px] font-black tracking-widest text-sky-400 bg-sky-500/10 px-2.5 py-1 rounded-full uppercase border border-sky-500/20">
              {isArabic ? "4. باقي الخدمات" : "4. AUTRES SERVICES"}
            </span>
          </div>
          <div className="space-y-1">
            <h3 className="text-xl font-black text-foreground group-hover:text-sky-400 transition-colors">
              {isArabic ? "4. باقي الأشياء والخدمات" : "4. Tous les Autres Services"}
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              {isArabic 
                ? (syncState === "live" ? "تصفح الخريطة المحدثة، مسارات الإخلاء، دليل النجاة وحالة التحديث في الأعلى." : "تصفح الخريطة، مسارات الإخلاء، دليل النجاة وحالة التحديث في الأعلى.")
                : "Consultez la carte, les routes d'évacuation, le guide de survie et l'état de synchronisation."}
            </p>
          </div>
          <div className="pt-2 flex items-center justify-between text-xs font-bold text-sky-400 border-t border-sky-500/20">
            <span>{isArabic ? "عرض كافة أدوات وخدمات المنصة 🌐" : "Voir tous les outils 🌐"}</span>
            <ChevronDown className="h-4 w-4 animate-bounce" />
          </div>
        </Button>

      </div>

      {/* QUICK DIRECT DIAL CARD */}
      <Card className="bg-zinc-900/80 border border-white/5 rounded-2xl p-4 md:p-5 shadow-lg">
        <h4 className="font-extrabold text-xs md:text-sm text-slate-200 text-center mb-3 flex items-center justify-center gap-2">
          <Phone className="h-4 w-4 text-red-500 animate-pulse" />
          <span>{isArabic ? "الاتصال المباشر بأرقام النجدة الرسمية لكل دولة" : "Numéros d'urgence officiels par pays"}</span>
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-w-3xl mx-auto">
          {EMERGENCY_CONTACTS.map((c, idx) => (
            <Button asChild variant="ghost" className="h-auto whitespace-normal p-0"><a
              key={`${c.countryFr}-${c.phone}`}
              href={`tel:${c.phone}`}
              className={`flex items-center justify-between p-3 bg-black/50 hover:bg-zinc-950 transition-all rounded-xl border ${idx === 0 ? "border-red-500/30 text-red-400" : "border-white/10 text-red-400"}`}
            >
              <div className="flex items-center gap-2.5">
                <span className="text-xl">🚒</span>
                <div className="text-start">
                  <p className="text-xs font-bold text-foreground">
                    {isArabic ? c.labelAr : c.labelFr} — {isArabic ? c.countryAr : c.countryFr}
                  </p>
                  <p className="text-[10px] text-muted">{isArabic ? c.noteAr : c.noteFr}</p>
                </div>
              </div>
              <span className="text-base font-black font-mono px-3 py-1 bg-red-500/20 rounded-lg border border-red-500/30">{c.phone}</span>
            </a></Button>
          ))}
        </div>
      </Card>

      {/* SECTION 4 EXPANDABLE LIST: ALL PLATFORM SERVICES */}
      <div id="all-services-section" className="pt-2 text-center space-y-4">
        <Button variant="ghost"
          type="button"
          onClick={() => setShowAllServices(!showAllServices)}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-xl text-xs font-bold text-gray-200 transition-all cursor-pointer shadow-md"
        >
          <LayoutGrid className="h-4 w-4 text-sky-400" />
          <span>
            {showAllServices
              ? (isArabic ? "إخفاء القائمة التفصيلية للخدمات" : "Masquer la liste des services")
              : (isArabic ? "عرض تفاصيل باقي خدمات المنصة (الخريطة، الراديو، الإخلاء، الذكاء الاصطناعي...)" : "Afficher tous les outils et services de la plateforme")}
          </span>
          {showAllServices ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>

        {showAllServices && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-start animate-fadeIn pt-2">
            {secondaryServices.map((act) => (
              <Button variant="ghost"
                key={act.id}
                onClick={() => onNavigate(act.id)}
                className={`h-auto whitespace-normal justify-start flex items-start p-3.5 rounded-xl border transition-all hover:-translate-y-0.5 shadow cursor-pointer ${act.color}`}
              >
                <div className="p-2.5 bg-zinc-950/70 rounded-lg shrink-0">
                  {act.icon}
                </div>
                <div className="mx-3 space-y-0.5">
                  <h4 className="text-xs font-extrabold text-foreground flex items-center gap-1 leading-tight">
                    <span>{isArabic ? act.titleAr : act.titleFr}</span>
                  </h4>
                  <p className="text-[10px] text-muted leading-normal">
                    {isArabic ? act.descAr : act.descFr}
                  </p>
                </div>
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* Solidarity Message Footer */}
      <div className="text-center text-[10px] text-muted py-2 max-w-md mx-auto leading-normal">
        <p className="italic">
          {isArabic
            ? "«إنقاذ الأرواح يبدأ بوعيك وتبليغك السريع. أنت لست وحدك، جميعاً متضامنون لحماية أهالينا.»"
            : "« Sauver des vies commence par votre réactivité. Ensemble, solidaires pour nos familles. »"}
        </p>
      </div>

    </div>
  );
}


