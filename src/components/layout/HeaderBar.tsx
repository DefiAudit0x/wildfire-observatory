import { memo, useEffect, useRef, useState } from "react";
import { Flame, Clock, RefreshCw, Bell, X, CheckCircle, AlertTriangle, AlertCircle, Info, Wifi, WifiOff, Phone, Globe } from "lucide-react";
import { EMERGENCY_CONTACTS } from "../../utils/emergency";
import { Language, Notification } from "../../types";
import { DATASET_KEYS, DatasetHealth, DatasetKey, computeSyncState, SyncState, STALE_AFTER_MS, NOW_TICK_MS, FailureReason } from "../../utils/datasetHealth";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";

interface HeaderBarProps {
  isArabic: boolean;
  lang: Language;
  notifications: Notification[];
  lastRefreshed: number;
  lastBackendContact: number;
  datasetHealth: Record<DatasetKey, DatasetHealth>;
  loading: boolean;
  meshStatus: "connecting" | "online" | "offline";
  meshNodeCount: number;
  onToggleLang: () => void;
  onRefresh: () => void;
  onMarkRead: (id: string) => void;
}

const REASON_WORDS: Record<FailureReason, { ar: string; fr: string }> = {
  transport: { ar: "فشل الشبكة", fr: "échec réseau" },
  http: { ar: "استجابة خادم خاطئة", fr: "réponse serveur" },
  parse: { ar: "JSON غير صالح", fr: "JSON invalide" },
  schema: { ar: "شكل بيانات غير صالح", fr: "données malformées" },
};

const DS_NAMES: Record<DatasetKey, { ar: string; fr: string }> = {
  reports: { ar: "البلاغات", fr: "Signalements" },
  satellites: { ar: "الأقمار الصناعية", fr: "Satellites" },
  wilayas: { ar: "الولايات", fr: "Wilayas" },
  sos: { ar: "نداءات الاستغاثة", fr: "SOS" },
  notifications: { ar: "الإشعارات", fr: "Notifications" },
};

/**
 * Computes the freshness of every dataset and one composite state.
 * A poll where only some endpoints answered is "partial" - the header never
 * claims "Live" when the satellites or SOS datasets are actually down.
 */

function HeaderBar({
  isArabic,
  lang,
  notifications,
  lastRefreshed,
  lastBackendContact,
  datasetHealth,
  loading,
  meshStatus,
  meshNodeCount,
  onToggleLang,
  onRefresh,
  onMarkRead,
}: HeaderBarProps) {
  const [showNotifications, setShowNotifications] = useState(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const notificationsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const [showEmergencies, setShowEmergencies] = useState(false);
  const [showSourceHealth, setShowSourceHealth] = useState(false);
  const emergenciesRef = useRef<HTMLDivElement | null>(null);
  const emergenciesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Publish the actual header height as a CSS variable so sticky siblings
  // (TabBar) can offset themselves below it. ResizeObserver catches every
  // height change (font loading, language switch, text scaling, zoom) rather
  // than only window resizes.
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const update = () => {
      document.documentElement.style.setProperty("--header-height", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Re-evaluate freshness every 30s without re-rendering the whole header on
  // a timer - only the badge/last-updated label depends on `nowTick`.
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), NOW_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const { states, sync } = computeSyncState(datasetHealth, nowTick);
  const freshSourceCount = DATASET_KEYS.filter((key) => states[key] === "live").length;
  const sourceCountLabel = isArabic
    ? `${freshSourceCount}/${DATASET_KEYS.length} مصادر حديثة`
    : `${freshSourceCount}/${DATASET_KEYS.length} sources à jour`;
  // Fix 30 (HDR-1): reachability is a present-tense claim, so it needs a
  // freshness window (the same 3-minute window the datasets use) AND a
  // non-offline composite - a contact from hours ago, or a contact
  // followed by total failure, must not read as "reachable now". The
  // "اتصال:" timestamp below stays as the honest historical record.
  const backendReachable =
    lastBackendContact > 0 &&
    nowTick - lastBackendContact <= STALE_AFTER_MS &&
    sync !== "offline";
  const backendLabel = isArabic
    ? backendReachable ? "الخادم متاح" : "الخادم غير متاح"
    : backendReachable ? "Serveur joignable" : "Serveur indisponible";

  // Honest "last update" wording: the primary clock is the moment of the last
  // FULL refresh, phrased per state so a partial sync never reads as a full
  // one. When the sync is partial the lastBackendContact badge (shown next to
  // it) carries the moment the server was last reached by ANY dataset.
  const lastUpdatedWording = isArabic
    ? sync === "live"
      ? "آخر تحديث:"
      : sync === "partial" || sync === "degraded"
        ? "آخر تحديث (جزئي):"
        : "آخر تحديث ناجح:"
    : sync === "live"
      ? "Dernière mise à jour :"
      : sync === "partial" || sync === "degraded"
        ? "Dernière mise à jour (partielle) :"
        : "Dernier succès :";

  const badgeMeta: Record<SyncState, { ar: string; fr: string; cls: string; titleAr: string; titleFr: string }> = {
    never: {
      ar: "مزامنة...",
      fr: "Sync...",
      cls: "bg-elevated text-subtle border border-border-subtle",
      titleAr: "بانتظار أول مزامنة مع الخادم",
      titleFr: "En attente de la première synchronisation",
    },
    live: {
      ar: "مباشر",
      fr: "Live",
      cls: "bg-danger text-on-danger hover:bg-danger active:bg-danger",
      titleAr: "جميع مصادر البيانات محدثة",
      titleFr: "Toutes les sources de données sont à jour",
    },
    partial: {
      ar: "متزامن جزئياً",
      fr: "Partiel",
      cls: "bg-amber/20 text-amber border border-warning/30",
      titleAr: "بعض المصادر محدثة، وبعضها فشل أو قديم",
      titleFr: "Certaines sources à jour, d'autres en échec ou anciennes",
    },
    degraded: {
      ar: "متعثر",
      fr: "Dégradé",
      cls: "bg-amber/20 text-amber border border-warning/30",
      titleAr: "آخر بيانات حديثة، لكن آخر محاولة تحديث فشلت",
      titleFr: "Données récentes, mais dernier rafraîchissement en échec",
    },
    stale: {
      ar: "بيانات قديمة",
      fr: "Données anciennes",
      cls: "bg-amber/20 text-amber border border-warning/30",
      titleAr: "آخر تحديث تجاوز حد الحداثة (3 دقائق)",
      titleFr: "Dernière actualisation trop ancienne (3 min)",
    },
    offline: {
      ar: "غير متصل",
      fr: "Hors ligne",
      cls: "bg-panel text-danger-text border border-danger-bright/40",
      titleAr: "تعذر الوصول إلى خادم المرصد - كل المصادر فشلت في آخر محاولة",
      titleFr: "Serveur inaccessible - toutes les sources ont échoué au dernier essai",
    },
  };

  // Bilingual per-source breakdown shown as a tooltip (title attribute).
  const sourceBreakdown = DATASET_KEYS.map((key) => {
    const st = states[key];
    const label = DS_NAMES[key];
    const when = datasetHealth[key].lastSuccess
      ? new Date(datasetHealth[key].lastSuccess).toLocaleTimeString(isArabic ? "ar-DZ" : "fr-DZ")
      : "";
    const word =
      st === "live"
        ? isArabic ? "مباشر" : "à jour"
        : st === "degraded"
          ? isArabic ? "فشل آخر محاولة" : "échec dernier essai"
          : st === "stale"
            ? isArabic ? "قديم" : "ancien"
            : isArabic ? "لم يُزامن" : "jamais sync";
    const reason = datasetHealth[key].lastFailureReason;
    const reasonSuffix = reason && st !== "live"
      ? ` (${isArabic ? REASON_WORDS[reason].ar : REASON_WORDS[reason].fr})`
      : "";
    return `${isArabic ? label.ar : label.fr}: ${word}${reasonSuffix}${when ? ` (${when})` : ""}`;
  }).join(", ");

  const badgeTitle = `${isArabic ? badgeMeta[sync].titleAr : badgeMeta[sync].titleFr}\n${sourceBreakdown}`;

  // Feel close a dropdown on Escape and restore focus to its trigger.
  const closeOnEscape = (setter: (v: boolean) => void, triggerRef: React.RefObject<HTMLButtonElement | null>) => {
    return (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        setter(false);
        triggerRef.current?.focus();
      }
    };
  };

  useEffect(() => {
    if (!showNotifications) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(e.target as Node)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [showNotifications]);

  useEffect(() => {
    if (!showEmergencies) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (emergenciesRef.current && !emergenciesRef.current.contains(e.target as Node)) {
        setShowEmergencies(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [showEmergencies]);

  return (
    <header ref={headerRef} className="lg:sticky top-0 z-[1100] border-b border-border-subtle bg-page px-4 py-3 md:px-8">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 lg:flex-row lg:items-center">
        {/* Platform Title */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-phosphor bg-elevated">
            <Flame className="h-6 w-6 text-phosphor" />
          </div>
          <div className="min-w-0 max-w-full">
            <h1 className="min-w-0 font-extrabold text-lg md:text-xl text-text  leading-tight flex flex-wrap items-center gap-2">
              <span className="min-w-0 break-words">
                {isArabic ? "المرصد الجزائري لحرائق الغابات والكوارث" : "Observatoire algérien des feux de forêt et des catastrophes"}
              </span>
              <span className="relative min-w-0 max-w-full">
                <Button
                  type="button"
                  title={badgeTitle}
                  aria-label={`${isArabic ? "تفاصيل صحة مصادر البيانات" : "Détails de santé des sources"} - ${isArabic ? badgeMeta[sync].ar : badgeMeta[sync].fr}`}
                  aria-expanded={showSourceHealth}
                  aria-controls="header-source-health"
                  onClick={() => setShowSourceHealth((value) => !value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setShowSourceHealth(false);
                  }}
                  variant="secondary"
                  size="sm"
                  className={`min-h-11 rounded-control px-2 text-sm font-semibold ${badgeMeta[sync].cls}`}
                >
                  {isArabic ? badgeMeta[sync].ar : badgeMeta[sync].fr}
                </Button>
                {showSourceHealth && (
                  <Card
                    variant="elevated"
                    id="header-source-health"
                    role="status"
                    aria-live="polite"
                    className={`relative z-[1200] mt-2 w-72 max-w-full lg:absolute lg:top-full rounded-card border border-border bg-panel p-3 text-sm normal-case ${isArabic ? "right-0" : "left-0"}`}
                  >
                    <p className="font-bold text-text mb-2">
                      {isArabic ? badgeMeta[sync].titleAr : badgeMeta[sync].titleFr}
                    </p>
                    <ul className="space-y-1 text-muted">
                      {sourceBreakdown.split(", ").map((source) => (
                        <li key={source} className="leading-relaxed">{source}</li>
                      ))}
                    </ul>
                  </Card>
                )}
              </span>
            </h1>
            <p className="sr-only text-sm text-muted mt-1">
              {isArabic
                ? "منصة تضامنية لمتابعة الكوارث والتبليغ الميداني الفوري والتأصيل الجغرافي"
                : "Plateforme citoyenne de suivi cartographique et de signalement d'urgence"}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold" aria-live="polite">
              <span className={sync === "live" ? "text-success" : "text-warning"}>
                {isArabic ? `حالة البيانات: ${isArabic ? badgeMeta[sync].ar : badgeMeta[sync].fr}` : `État des données : ${badgeMeta[sync].fr}`}
              </span>
              <span className="text-muted">{sourceCountLabel}</span>
              <span className={backendReachable ? "text-phosphor" : "text-danger"}>{backendLabel}</span>
            </div>
          </div>
        </div>

        {/* Quick info and Bilingual selector */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {/* Last refreshed status */}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted">
            <Clock className="h-3.5 w-3.5 text-muted" />
            <span title={sourceBreakdown}>
              {lastUpdatedWording} {lastRefreshed > 0 ? new Date(lastRefreshed).toLocaleTimeString(isArabic ? "ar-DZ" : "fr-DZ") : "--:--:--"}
            </span>
            {/* When the sync is partial/degraded the full-refresh clock is not the
                truth about backend reachability: lastBackendContact is where the
                server was LAST reached by any dataset. */}
            {sync !== "live" && lastBackendContact > 0 && (
              <span
                title={isArabic
                  ? "آخر لحظة تم فيها الاتصال بالخادم بنجاح (مصدر واحد على الأقل)"
                  : "Dernier contact réussi avec le serveur (au moins une source)"}
                className="text-xs text-muted"
              >
               , {isArabic ? "اتصال:" : "contact:"} {new Date(lastBackendContact).toLocaleTimeString(isArabic ? "ar-DZ" : "fr-DZ")}
              </span>
            )}
            <Button
              onClick={onRefresh}
              disabled={loading}
              variant="ghost"
              size="icon"
              iconOnly
              className="size-11 min-h-11 rounded p-1 hover:bg-panel"
              title={isArabic ? "تحديث البيانات الآن" : "Actualiser les données"}
              aria-label={isArabic ? "تحديث البيانات الآن" : "Actualiser les données"}
            >
              <RefreshCw className={`h-3 w-3 text-muted ${loading ? "animate-spin text-danger" : ""}`} />
            </Button>
          </div>

          {/* Notifications Bell */}
          <div className="relative min-w-0 max-w-full" ref={notificationsRef}>
            <button
              ref={notificationsTriggerRef}
              onClick={() => setShowNotifications((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setShowNotifications(false);
              }}
              className="relative min-h-11 min-w-11 rounded-control border border-control-border bg-elevated p-2 transition-colors hover:bg-text/10"
              title={isArabic ? "الإشعارات" : "Notifications"}
              aria-label={
                unreadCount > 0
                  ? isArabic
                    ? `الإشعارات - ${unreadCount} غير مقروءة`
                    : `Notifications - ${unreadCount} non lue(s)`
                  : isArabic
                    ? "الإشعارات"
                    : "Notifications"
              }
              aria-expanded={showNotifications}
              aria-controls="header-notifications-panel"
              aria-haspopup="true"
            >
              <Bell className="h-4 w-4 text-text" />
              {unreadCount > 0 && <span className="ms-1 text-xs text-amber">{unreadCount}</span>}
            </button>

            {showNotifications && (
              <Card
                variant="elevated"
                id="header-notifications-panel"
                role="region"
                aria-label={isArabic ? "قائمة الإشعارات" : "Liste des notifications"}
                onKeyDown={closeOnEscape(setShowNotifications, notificationsTriggerRef)}
                className={`relative z-[1200] mt-2 w-72 max-w-full overflow-hidden lg:absolute lg:top-full rounded-card border border-control-border bg-panel p-0  ${isArabic ? "left-0 md:left-auto md:right-0" : "right-0"}`}
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-border/10 bg-panel/50">
                  <h2 className="font-bold text-sm text-text">{isArabic ? "الإشعارات" : "Notifications"}</h2>
                  <Button
                    onClick={() => setShowNotifications(false)}
                    variant="ghost"
                    size="icon"
                    iconOnly
                    className="size-11 min-h-11 rounded-control p-1 text-muted hover:bg-text/10 hover:text-text"
                    aria-label={isArabic ? "إغلاق" : "Fermer"}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-sm text-muted">
                      {isArabic ? "لا توجد إشعارات" : "Aucune notification"}
                    </div>
                  ) : (
                    <div className="flex flex-col">
                      {notifications.map((n) => {
                        const content = (
                          <div className="flex items-start gap-3">
                            <div className="shrink-0 mt-0.5">
                              {n.type === "success" && <CheckCircle className="h-4 w-4 text-phosphor" />}
                              {n.type === "warning" && <AlertTriangle className="h-4 w-4 text-amber" />}
                              {n.type === "error" && <AlertCircle className="h-4 w-4 text-danger" />}
                              {n.type === "info" && <Info className="h-4 w-4 text-text" />}
                            </div>
                            <div className="flex-1">
                              <h3 className={`text-xs font-bold ${!n.read ? "text-text" : "text-muted"}`}>
                                {isArabic ? n.titleAr : n.titleFr}
                              </h3>{" "}
                              <p className="text-xs text-muted mt-1 leading-relaxed">
                                {isArabic ? n.bodyAr : n.bodyFr}
                              </p>{" "}
                              <div className="text-xs text-subtle mt-2">
                                {new Date(n.timestamp).toLocaleString(isArabic ? "ar-DZ" : "fr-DZ")}
                              </div>
                            </div>
                          </div>
                        );
                        // Unread = an action ("mark as read") → a real button.
                        // Read = pure information → a plain non-interactive row.
                        return n.read ? (
                          <div key={n.id} className="p-4 border-b border-border/5 last:border-0">
                            {content}
                          </div>
                        ) : (
                          <Button
                            key={n.id}
                            type="button"
                            onClick={() => onMarkRead(n.id)}
                            variant="ghost"
                            className="flex w-full flex-col items-stretch justify-start gap-0 rounded-none border-b border-border/5 p-4 text-left font-normal last:border-0 bg-text/5 hover:bg-text/10"
                            aria-label={`${isArabic ? `تحديد الإشعار كمقروء: ${n.titleAr}` : `Marquer comme lu : ${n.titleFr}`} - ${isArabic ? n.bodyAr : n.bodyFr} - ${new Date(n.timestamp).toLocaleString(isArabic ? "ar-DZ" : "fr-DZ")}`}
                          >
                            {content}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Card>
            )}
          </div>

          {/* Server relay status badge - this is the WebSocket server relay, not
              the phone-to-phone mesh (Bluetooth/Meshtastic), which is shown only
              when the local transport actually exists. */}
          <Button
            onClick={onRefresh}
            title={isArabic
              ? "ترحيل الخادم عبر WebSocket - يوهّد البلاغات بين الأجهزة والخادم. شبكة الهاتف-لهاتف تُعرض هنا عند توفرها."
              : "Relais serveur via WebSocket - synchronise les signalements entre appareils et serveur. Le mesh téléphone-à-téléphone apparaîtra ici quand il sera disponible."}
            aria-label={`${isArabic ? "حالة ترحيل الخادم - اضغط للتحديث" : "État du relais serveur - cliquer pour actualiser"} - ${isArabic ? "ترحيل: الخادم" : "Relais serveur"}${meshStatus === "online" && meshNodeCount > 0 ? `: ${meshNodeCount}` : ""}`}
            variant="secondary"
            size="sm"
            className={`hidden min-h-11 items-center gap-1.5 rounded-control px-2.5 py-1 text-xs font-bold transition-colors md:flex ${
              meshStatus === "online"
                ? "bg-phosphor/10 border-phosphor/30 text-success"
                : meshStatus === "connecting"
                  ? "bg-amber/10 border-amber/30 text-warning"
                  : "bg-elevated border-border-subtle text-subtle"
            }`}
          >
            {meshStatus === "online" ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            <span>
              {isArabic ? "ترحيل: الخادم" : "Relais serveur"}
              {meshStatus === "online" && meshNodeCount > 0 ? `: ${meshNodeCount}` : ""}
            </span>
          </Button>

          {/* Emergency hotlines: official numbers per country, never a single hidden assumption */}
          <div className="relative min-w-0 max-w-full" ref={emergenciesRef}>
            <button
              ref={emergenciesTriggerRef}
              onClick={() => setShowEmergencies((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setShowEmergencies(false);
              }}
              aria-expanded={showEmergencies}
              aria-controls="header-emergencies-panel"
              aria-haspopup="true"
              title={isArabic ? "أرقام الطوارئ الرسمية حسب البلد" : "Numéros d'urgence officiels par pays"}
              className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-control border border-danger/30 bg-panel px-3 py-1.5 text-xs font-black text-danger-text transition-colors hover:border-danger/50 hover:bg-panel"
            >
              <Phone className="h-3.5 w-3.5 text-danger shrink-0" />
              <span>{isArabic ? "أرقام الطوارئ" : "Urgences"}</span>
            </button>

            {showEmergencies && (
              <Card
                variant="elevated"
                id="header-emergencies-panel"
                role="region"
                aria-label={isArabic ? "أرقام الطوارئ حسب البلد" : "Numéros d'urgence par pays"}
                onKeyDown={closeOnEscape(setShowEmergencies, emergenciesTriggerRef)}
                className={`relative z-[1200] mt-2 w-72 max-w-full overflow-hidden lg:absolute lg:top-full rounded-card border border-control-border bg-panel p-0  ${isArabic ? "left-0 md:left-auto md:right-0" : "right-0"}`}
              >
                <div className="px-4 py-3 border-b border-border/10 bg-panel/50">
                  <h2 className="font-bold text-sm text-text">
                    {isArabic ? "أرقام الطوارئ الرسمية - شمال إفريقيا" : "Numéros d'urgence - Afrique du Nord"}
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    {isArabic
                      ? "الجزائر, المغرب, تونس, ليبيا, موريتانيا"
                      : "Algérie, Maroc, Tunisie, Libye, Mauritanie"}
                  </p>
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                  {EMERGENCY_CONTACTS.map((c) => (
                    <a
                      key={`${c.countryFr}-${c.phone}`}
                      href={`tel:${c.phone}`}
                      className="flex items-center justify-between p-3 border-b border-border/5 last:border-0 hover:bg-text/5 transition-colors"
                    >
                      <div>
                        <p className="text-xs font-bold text-text">
                          {isArabic ? c.labelAr : c.labelFr} - {isArabic ? c.countryAr : c.countryFr}
                        </p>
                        <p className="text-xs text-muted">{isArabic ? c.noteAr : c.noteFr}</p>
                      </div>
                      <span className="text-sm font-black font-mono px-2.5 py-1 rounded-control border border-danger/30 bg-panel text-danger">{c.phone}</span>
                    </a>
                  ))}
                </div>
                <div className="px-4 py-2 bg-page/40 border-t border-border/5 text-xs text-muted">
                  {isArabic
                    ? "المصدر: النشر الرسمي لهيئات الحماية المدنية والطوارئ الوطنية - ليبيا محدثة 2025. يُعاد التحقق قبل أي عرض رسمي."
                    : "Source : publications officielles des protections civiles nationales - Libye mise à jour 2025. À revérifier avant usage officiel."}
                </div>
              </Card>
            )}
          </div>

          {/* Language Toggle */}
          <Button
            onClick={onToggleLang}
            variant="secondary"
            size="sm"
            className="min-h-11 rounded-control border-control-border bg-page px-3 py-1.5 text-xs text-text hover:bg-panel hover:text-text"
          >
            <Globe className="h-3.5 w-3.5 text-muted" />
            <span className="font-bold">{lang === "ar" ? "Français" : "العربية"}</span>
          </Button>
        </div>
      </div>
    </header>
  );
}

export default memo(HeaderBar);
