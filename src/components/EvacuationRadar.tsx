import { useEffect, useMemo, useRef, useState, useId } from "react";
import {
  Activity, AlertTriangle, Compass, Crosshair, Flame, MapPinned,
  Satellite, ShieldCheck, Target, Wind,
} from "lucide-react";
import { Report, SatelliteHotspot } from "../types";
import { haversineKm } from "../utils/geo";
import { isFreshThreatTimestamp } from "../utils/threats";
import { Card } from "./ui/Card";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

interface EvacuationRadarProps {
  reports: Report[];
  satellites?: SatelliteHotspot[];
  userLocation: { lat: number; lng: number } | null;
  isLocationStale?: boolean;
  locationAccuracy?: number | null;
  lang: "ar" | "fr";
}

interface Blip {
  key: string;
  kind: "verified" | "pending" | "satellite";
  distance: number;
  bearing: number;
  label: string;
  opacity: number;
  timestamp: string;
  confidence?: number;
}

// Display observations only: no fire-spread model, safe route, or safety guarantee.
const RANGE_KM = 30;
const MAX_TARGETS = 50;
// Open-Meteo current conditions have a 15-minute cadence; allow one cycle plus delivery lag.
const WIND_OBSERVATION_MAX_AGE_MS = 20 * 60 * 1000;
function validCoordinates(location: { lat: number; lng: number } | null): boolean {
  return location !== null && Number.isFinite(location.lat) && Math.abs(location.lat) <= 90 &&
    Number.isFinite(location.lng) && Math.abs(location.lng) <= 180;
}
const WIND_MAX_AGE_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 30 * 1000;
const RADAR_CX = 200;
const RADAR_CY = 200;
const RADAR_RADIUS = 166;

function bearingBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLon = ((lng2 - lng1) * Math.PI) / 180;
  const lat1Rad = (lat1 * Math.PI) / 180;
  const lat2Rad = (lat2 * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2Rad);
  const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) -
    Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function polarPoint(bearing: number, radius: number, cx = RADAR_CX, cy = RADAR_CY): [number, number] {
  const radians = (bearing * Math.PI) / 180;
  return [cx + radius * Math.sin(radians), cy - radius * Math.cos(radians)];
}

function formatAge(timestamp: string, nowMs: number, isArabic: boolean): string {
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) return isArabic ? "وقت غير معروف" : "Heure inconnue";
  const minutes = Math.max(0, Math.floor((nowMs - parsed) / 60000));
  if (minutes < 1) return isArabic ? "أقل من دقيقة" : "Moins d’une minute";
  if (minutes < 60) return isArabic ? "قبل " + minutes + " د" : "Il y a " + minutes + " min";
  const hours = Math.floor(minutes / 60);
  return isArabic ? "قبل " + hours + " س" : "Il y a " + hours + " h";
}

export default function EvacuationRadar({
  reports, satellites = [], userLocation: suppliedLocation, lang, isLocationStale = false, locationAccuracy = null,
}: EvacuationRadarProps) {
  const userLocation = validCoordinates(suppliedLocation) ? suppliedLocation : null;
  const isArabic = lang === "ar";
  const nearThresholdKm = Math.max(0.001, Number.isFinite(locationAccuracy) && locationAccuracy !== null ? Math.max(0, locationAccuracy) / 1000 : 0);
  const isCoLocated = (blip: Blip) => blip.distance <= nearThresholdKm;
  const windLat = userLocation?.lat.toFixed(2);
  const windLng = userLocation?.lng.toFixed(2);
  const radarId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [selectedBlipKey, setSelectedBlipKey] = useState<string | null>(null);
  const [hoveredBlipKey, setHoveredBlipKey] = useState<string | null>(null);
  const windExpiryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wind, setWind] = useState<{
    direction: number; speed: number; temperature: number; fetchedAtMs: number; observedAtMs: number;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const clock = setInterval(() => setNowMs(Date.now()), 60 * 1000);
    return () => clearInterval(clock);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (windLat === undefined || windLng === undefined) {
      setWind(null);
      return;
    }
    setWind(null);

    const fetchWind = async () => {
      const ageOutStaleWind = () => {
        if (cancelled) return;
        setWind((previous) => previous && (
          Date.now() - previous.fetchedAtMs > WIND_MAX_AGE_MS ||
          Date.now() - previous.observedAtMs > WIND_OBSERVATION_MAX_AGE_MS
        ) ? null : previous);
      };
      try {
        const response = await fetch(
          "https://api.open-meteo.com/v1/forecast?latitude=" +
          windLat + "&longitude=" + windLng +
          "&current=temperature_2m,wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh&timezone=GMT",
          { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
        );
        if (!response.ok) {
          ageOutStaleWind();
          return;
        }
        const data = await response.json();
        const current = data?.current;
        // GMT is explicit in the request; timezone-less provider times are UTC.
        const time = current?.time;
        const observedAtMs = typeof time === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.test(time)
          ? Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(time) ? time : time + "Z") : NaN;
        if (!current || !Number.isFinite(current.temperature_2m) ||
            !Number.isFinite(current.wind_speed_10m) ||
            !Number.isFinite(current.wind_direction_10m) || current.wind_speed_10m < 0 ||
            current.wind_speed_10m > 500 || current.wind_direction_10m < 0 || current.wind_direction_10m > 360 ||
            !Number.isFinite(observedAtMs) || Date.now() - observedAtMs > WIND_OBSERVATION_MAX_AGE_MS ||
            observedAtMs - Date.now() > 2 * 60 * 1000) {
          ageOutStaleWind();
          return;
        }
        if (cancelled) return;
        setWind({
          direction: ((Math.round(current.wind_direction_10m) % 360) + 360) % 360,
          speed: Math.round(current.wind_speed_10m * 10) / 10,
          temperature: Math.round(current.temperature_2m * 10) / 10,
          fetchedAtMs: Date.now(),
          observedAtMs,
        });
        if (windExpiryRef.current !== null) clearTimeout(windExpiryRef.current);
        windExpiryRef.current = setTimeout(ageOutStaleWind, Math.min(WIND_MAX_AGE_MS, WIND_OBSERVATION_MAX_AGE_MS - (Date.now() - observedAtMs)) + 1);
      } catch {
        ageOutStaleWind();
      }
    };

    // Legacy consent mismatch: rounded coordinates go to Open-Meteo without
    // the explicit heartbeat consent. Changing that gate needs a product decision.
    // Rounded dependencies retain the reading and timer through GPS jitter.
    void fetchWind();
    const refreshTimer = setInterval(() => void fetchWind(), WIND_MAX_AGE_MS);
    return () => {
      cancelled = true;
      clearInterval(refreshTimer);
      if (windExpiryRef.current !== null) clearTimeout(windExpiryRef.current);
    };
  }, [windLat, windLng]);

  const getDirectionName = (angle: number) => {
    if (!Number.isFinite(angle)) return isArabic ? "غير متاح" : "indisponible";
    const directions = isArabic
      ? ["الشمال", "الشمال الشرقي", "الشرق", "الجنوب الشرقي", "الجنوب", "الجنوب الغربي", "الغرب", "الشمال الغربي"]
      : ["Nord", "Nord-Est", "Est", "Sud-Est", "Sud", "Sud-Ouest", "Ouest", "Nord-Ouest"];
    return directions[Math.round(((angle % 360) / 45)) % 8];
  };
  const getBearingDirection = (angle: number) => {
    if (!Number.isFinite(angle)) return isArabic ? "غير متاح" : "N/A";
    const directions = isArabic
      ? ["شمال", "شمال شرقي", "شرق", "جنوب شرقي", "جنوب", "جنوب غربي", "غرب", "شمال غربي"]
      : ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
    return directions[Math.round(((angle % 360) / 45)) % 8];
  };

  const allBlips = useMemo<Blip[]>(() => {
    if (!userLocation) return [];
    const reportBlips: Blip[] = reports
      .filter((report) => report.status === "verified" || report.status === "pending")
      .filter((report) => validCoordinates(report))
      .filter((report) => isFreshThreatTimestamp(report.timestamp, nowMs))
      .map((report) => ({
        key: "rep-" + report.id,
        kind: report.status === "verified" ? ("verified" as const) : ("pending" as const),
        distance: haversineKm(userLocation.lat, userLocation.lng, report.lat, report.lng),
        bearing: bearingBetween(userLocation.lat, userLocation.lng, report.lat, report.lng),
        label: report.locationName || (isArabic ? "بلاغ ميداني" : "Signalement terrain"),
        opacity: 1,
        timestamp: report.timestamp,
      }));
    const satelliteBlips: Blip[] = satellites
      .filter((hotspot) => hotspot.confidence >= 70)
      .filter((hotspot) => validCoordinates(hotspot))
      .filter((hotspot) => isFreshThreatTimestamp(hotspot.scanTime, nowMs))
      .map((hotspot) => ({
        key: "sat-" + hotspot.id,
        kind: "satellite" as const,
        distance: haversineKm(userLocation.lat, userLocation.lng, hotspot.lat, hotspot.lng),
        bearing: bearingBetween(userLocation.lat, userLocation.lng, hotspot.lat, hotspot.lng),
        label: (isArabic ? "نقطة ساخنة " : "Point chaud ") + "(" + hotspot.satellite + ")",
        opacity: 1,
        timestamp: hotspot.scanTime,
        confidence: hotspot.confidence,
      }));
    // Collapse duplicate IDs within each source; report/satellite IDs remain distinct.
    // Prefer the newest eligible observation for a repeated ID.
    const unique = new Map<string, Blip>();
    for (const blip of [...reportBlips, ...satelliteBlips]) {
      const previous = unique.get(blip.key);
      if (!previous || Date.parse(blip.timestamp) > Date.parse(previous.timestamp)) unique.set(blip.key, blip);
    }
    return [...unique.values()]
      .filter((blip) => Number.isFinite(blip.distance) && blip.distance <= RANGE_KM)
      .sort((a, b) => a.distance - b.distance)
      .map((blip) => {
        const parsed = Date.parse(blip.timestamp);
        const ageMs = Number.isFinite(parsed) ? Math.max(0, nowMs - parsed) : 0;
        return { ...blip, opacity: Math.max(0.28, 1 - (ageMs / (30 * 60 * 1000)) * 0.72) };
      });
  }, [reports, satellites, userLocation, nowMs, isArabic]);

  const blips = allBlips.slice(0, MAX_TARGETS);
  const excluded = {
    status: reports.filter(r => r.status !== "verified" && r.status !== "pending").length,
    coordinates: [...reports, ...satellites].filter(r => !validCoordinates(r)).length,
    time: reports.filter(r => !isFreshThreatTimestamp(r.timestamp, nowMs)).length + satellites.filter(s => !isFreshThreatTimestamp(s.scanTime, nowMs)).length,
    confidence: satellites.filter(s => !(s.confidence >= 70)).length,
  };

  useEffect(() => {
    if (selectedBlipKey && !blips.some((blip) => blip.key === selectedBlipKey)) setSelectedBlipKey(null);
    if (hoveredBlipKey && !blips.some((blip) => blip.key === hoveredBlipKey)) setHoveredBlipKey(null);
  }, [blips, hoveredBlipKey, selectedBlipKey]);

  const windFresh = wind !== null && nowMs - wind.fetchedAtMs <= WIND_MAX_AGE_MS && nowMs - wind.observedAtMs <= WIND_OBSERVATION_MAX_AGE_MS && wind.observedAtMs - nowMs <= 120000;
  const driftHeading = windFresh && wind ? (wind.direction + 180) % 360 : null;
  const closestFire = blips[0] ?? null;
  const oppositeFireHeading = closestFire && !isCoLocated(closestFire) ? (closestFire.bearing + 180) % 360 : null;
  const focusedBlip = blips.find((blip) => blip.key === (hoveredBlipKey ?? selectedBlipKey)) ?? null;
  const sweepActive = userLocation !== null && windFresh;
  const verifiedCount = allBlips.filter((blip) => blip.kind === "verified").length;
  const pendingCount = allBlips.filter((blip) => blip.kind === "pending").length;
  const satelliteCount = allBlips.filter((blip) => blip.kind === "satellite").length;

  const windDirectionLabel = windFresh && wind ? getDirectionName(wind.direction) : (isArabic ? "غير متاح" : "Indisponible");
  const spreadSectorPath = (() => {
    if (driftHeading === null) return null;
    const radius = RADAR_RADIUS * 0.58;
    const [x1, y1] = polarPoint(driftHeading - 22, radius);
    const [x2, y2] = polarPoint(driftHeading + 22, radius);
    return "M " + RADAR_CX + " " + RADAR_CY + " L " + x1.toFixed(1) + " " + y1.toFixed(1) +
      " A " + radius + " " + radius + " 0 0 1 " + x2.toFixed(1) + " " + y2.toFixed(1) + " Z";
  })();
  const windArrow = (() => {
    if (!windFresh || !wind) return null;
    const from = polarPoint(wind.direction, RADAR_RADIUS * 0.72);
    const to = polarPoint(wind.direction, RADAR_RADIUS * 0.27);
    return { x1: from[0], y1: from[1], x2: to[0], y2: to[1] };
  })();
  const plotPoint = (blip: Blip): [number, number] => {
    const radians = (blip.bearing * Math.PI) / 180;
    const eastKm = Math.sin(radians) * blip.distance;
    const northKm = Math.cos(radians) * blip.distance;
    const scale = 164 / RANGE_KM;
    return [300 + eastKm * scale, 214 - northKm * scale];
  };
  const ringKm = [7.5, 15, 22.5, 30];
  const compassLabels = isArabic
    ? [{ label: "شمال", bearing: 0 }, { label: "شرق", bearing: 90 }, { label: "جنوب", bearing: 180 }, { label: "غرب", bearing: 270 }]
    : [{ label: "N", bearing: 0 }, { label: "E", bearing: 90 }, { label: "S", bearing: 180 }, { label: "W", bearing: 270 }];

  const t = {
    eyebrow: isArabic ? "مركز المراقبة الميدانية / 01" : "MONITEUR TERRAIN / 01",
    title: isArabic ? "رادار الموقف الميداني" : "Radar de situation terrain",
    subtitle: isArabic ? "صورة مكانية موحدة للبلاغات والرصد الفضائي والطقس المحلي" : "Vue spatiale des signalements, détections satellites et météo locale",
    live: isArabic ? "بيانات الرياح حديثة" : "Vent récent",
    waiting: isArabic ? "بانتظار البيانات" : "En attente des données",
    range: isArabic ? "نطاق الرصد" : "Rayon de surveillance",
    targets: isArabic ? "الأهداف" : "Cibles",
    verified: isArabic ? "بلاغات مؤكدة" : "Signalements vérifiés",
    pending: isArabic ? "قيد التحقق" : "En vérification",
    satellite: isArabic ? "رصد فضائي" : "Détections satellites",
    mapTitle: isArabic ? "المشهد الجغرافي" : "Situation géographique",
    mapSub: isArabic ? "إسقاط إحداثي نسبي حول موقعك · 30 كم" : "Projection relative autour de votre position · 30 km",
    mapNote: isArabic ? "مخطط إحداثي — لا يعرض الطرق أو التضاريس" : "Projection de coordonnées — routes et relief non affichés",
    radarTitle: isArabic ? "النطاق الراداري" : "Portée radar",
    radarSub: isArabic ? "سمت ومسافة من نقطة الرصد" : "Relèvement et distance depuis l’observateur",
    weather: isArabic ? "الطقس المحلي" : "Météo locale",
    surfaceWind: isArabic ? "اتجاه الرياح السطحية" : "Direction du vent de surface",
    temperature: isArabic ? "الحرارة" : "Température",
    updated: isArabic ? "آخر قراءة" : "Dernière lecture",
    nearest: isArabic ? "أقرب مصدر رصد" : "Source détectée la plus proche",
    noTargets: isArabic ? "لا توجد أهداف تستوفي معايير العرض" : "Aucune cible ne satisfait les critères d’affichage",
    criteria: isArabic ? "نافذة العرض 30 دقيقة ضمن 30 كم؛ ثقة الأقمار ≥70%." : "Fenêtre de 30 minutes dans un rayon de 30 km; confiance satellite ≥70 %.",
    near: isArabic ? "في موقعك / قريب جدًا؛ السمت غير محدد" : "À votre position / très proche; relèvement indéfini",
    localPlot: isArabic ? "مخطط محلي · مسافة وسمت" : "Projection locale · distance et relèvement",
    projection: isArabic ? "إسقاط شعاعي محلي · كيلومتر" : "Projection radiale locale · kilomètres",
    noLocation: isArabic ? "الموقع غير محدد" : "Position non définie",
    selectTarget: isArabic ? "اختر هدفاً لعرض تفاصيله" : "Sélectionnez une cible pour afficher ses détails",
    targetList: isArabic ? "سجل الأهداف القريبة" : "Cibles à proximité",
    limits: isArabic ? "تنبيه حول تفسير البيانات" : "Limites d’interprétation",
    limitText: isArabic
      ? "هذا العرض لا يحسب انتشار الحريق ولا يحدد طريق إخلاء آمناً. اتجاه الرياح مرجع جوي فقط، والاتجاه المعاكس لأقرب مصدر ليس مسار نجاة."
      : "Cet affichage ne modélise pas la propagation du feu et ne définit aucune voie d’évacuation sûre. Le vent est une référence météo; la direction opposée à la source la plus proche n’est pas un itinéraire de fuite.",
    official: isArabic ? "اتبع تعليمات الحماية المدنية" : "Suivez les consignes de la Protection civile",
  };

  const statusLabel = (blip: Blip) => blip.kind === "verified" ? (isArabic ? "مؤكد" : "Vérifié") : blip.kind === "pending" ? t.pending : (isArabic ? "فضائي" : "Satellite");
  const bearingLabel = (blip: Blip) => isCoLocated(blip) ? t.near : blip.bearing.toFixed(0) + "° · " + getBearingDirection(blip.bearing);

  return (
    <Card variant="page" className="overflow-hidden border border-border bg-elevated p-0 font-sans text-text" dir={isArabic ? "rtl" : "ltr"}>
      <style>{"@keyframes radar-sweep-hybrid { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }"}</style>

      <header className="flex flex-col gap-3 border-b border-border bg-page/70 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center border border-phosphor/30 bg-phosphor/5 text-phosphor">
            <Crosshair className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-phosphor">{t.eyebrow}</p>
            <h2 className="mt-1 text-lg font-black tracking-tight text-text sm:text-xl">{t.title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">{t.subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={windFresh ? "success" : "warning"} className="min-h-8 rounded-sm px-2.5 font-mono text-[11px]">
            <span className={"inline-block size-1.5 rounded-full " + (windFresh ? "bg-phosphor" : "bg-amber")} />
            {windFresh ? t.live : t.waiting}
          </Badge>
          <div className="border border-border bg-panel px-3 py-2 text-xs">
            <span className="text-muted">{t.range}: </span><strong className="font-mono text-text" dir="ltr">30 km</strong>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-4">
        <div className="bg-panel px-3 py-3 sm:px-4">
          <div className="flex items-center gap-2 text-muted"><Target className="size-4" /><span className="text-[11px]">{t.targets}</span></div>
          <p className="mt-2 font-mono text-2xl font-black tabular-nums text-text" dir="ltr">{allBlips.length.toString().padStart(2, "0")}</p>
          <p className="mt-1 text-[10px] text-muted">{isArabic ? "ضمن نطاق 30 كم" : "Dans le rayon de 30 km"}</p>
        </div>
        <div className="bg-panel px-3 py-3 sm:px-4">
          <div className="flex items-center gap-2 text-muted"><ShieldCheck className="size-4 text-danger" /><span className="text-[11px]">{t.verified}</span></div>
          <p className="mt-2 font-mono text-2xl font-black tabular-nums text-danger" dir="ltr">{verifiedCount.toString().padStart(2, "0")}</p>
          <p className="mt-1 text-[10px] text-muted">{isArabic ? "بلاغات حديثة" : "Récents"}</p>
        </div>
        <div className="bg-panel px-3 py-3 sm:px-4">
          <div className="flex items-center gap-2 text-muted"><Activity className="size-4 text-amber" /><span className="text-[11px]">{t.pending}</span></div>
          <p className="mt-2 font-mono text-2xl font-black tabular-nums text-amber" dir="ltr">{pendingCount.toString().padStart(2, "0")}</p>
          <p className="mt-1 text-[10px] text-muted">{isArabic ? "بلاغات غير مؤكدة" : "Non confirmés"}</p>
        </div>
        <div className="bg-panel px-3 py-3 sm:px-4">
          <div className="flex items-center gap-2 text-muted"><Satellite className="size-4 text-amber" /><span className="text-[11px]">{t.satellite}</span></div>
          <p className="mt-2 font-mono text-2xl font-black tabular-nums text-amber" dir="ltr">{satelliteCount.toString().padStart(2, "0")}</p>
          <p className="mt-1 text-[10px] text-muted">{isArabic ? "ثقة 70% فأكثر" : "Confiance ≥ 70 %"}</p>
        </div>
      </div>

      {userLocation && <p className="px-4 py-2 text-xs text-amber">{isLocationStale ? (isArabic ? "موقع قديم: الحسابات من آخر موقع معروف. " : "Position ancienne : calculs depuis la dernière position connue. ") : ""}{Number.isFinite(locationAccuracy) && locationAccuracy !== null && locationAccuracy >= 0 ? "GPS ±" + Math.round(locationAccuracy) + " m" : (isArabic ? "دقة الموقع غير معروفة" : "Précision de position inconnue")}</p>}
      <div className="grid grid-cols-1 gap-4 p-3 sm:p-4 xl:grid-cols-12">
        <section className="min-w-0 xl:col-span-8" aria-labelledby={radarId + "-map-title"}>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 id={radarId + "-map-title"} className="flex items-center gap-2 text-sm font-bold text-text"><MapPinned className="size-4 text-phosphor" aria-hidden="true" />{t.mapTitle}</h3>
              <p className="mt-1 text-[11px] text-muted">{t.mapSub}</p>
            </div>
            <span className="font-mono text-[10px] text-muted" dir="ltr">{userLocation ? userLocation.lat.toFixed(4) + " / " + userLocation.lng.toFixed(4) : t.noLocation}</span>
          </div>

          <div className="relative overflow-hidden border border-border bg-page">
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between border-b border-border/70 bg-page/85 px-3 py-2">
              <span className="font-mono text-[10px] tracking-wider text-phosphor">{t.localPlot}</span>
              <span className="font-mono text-[10px] text-muted" dir="ltr">R 30.0 KM</span>
            </div>
            <svg viewBox="0 0 600 430" className="block w-full" role="img" aria-label={isArabic ? "مخطط جغرافي نسبي للأهداف حول موقعك" : "Projection géographique relative des cibles autour de votre position"}>
              <defs>
                <pattern id={radarId + "-grid"} width="30" height="30" patternUnits="userSpaceOnUse">
                  <path d="M 30 0 L 0 0 0 30" fill="none" stroke="var(--color-border)" strokeWidth="0.8" />
                </pattern>
                <radialGradient id={radarId + "-map-glow"}>
                  <stop offset="0%" stopColor="var(--color-phosphor)" stopOpacity="0.10" />
                  <stop offset="100%" stopColor="var(--color-phosphor)" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect width="600" height="430" fill="var(--color-page)" />
              <rect width="600" height="430" fill={"url(#" + radarId + "-grid)"} />
              <circle cx="300" cy="214" r="164" fill={"url(#" + radarId + "-map-glow)"} />
              {[41, 82, 123, 164].map((radius, index) => (
                <g key={radius}>
                  <circle cx="300" cy="214" r={radius} fill="none" stroke="var(--color-phosphor)" strokeOpacity={index === 3 ? 0.36 : 0.15} strokeDasharray={index === 3 ? "none" : "3 5"} />
                  <text x="308" y={214 - radius + 12} fill="var(--color-muted)" fontSize="16" direction="ltr">{(index + 1) * 7.5} km</text>
                </g>
              ))}
              <line x1="300" y1="34" x2="300" y2="394" stroke="var(--color-phosphor)" strokeOpacity="0.18" strokeDasharray="5 7" />
              <line x1="86" y1="214" x2="514" y2="214" stroke="var(--color-phosphor)" strokeOpacity="0.18" strokeDasharray="5 7" />
              <text x="300" y="28" textAnchor="middle" fill="var(--color-text)" fontSize="12" fontWeight="700">{isArabic ? "شمال" : "NORD"}</text>
              <text x="300" y="418" textAnchor="middle" fill="var(--color-muted)" fontSize="10">{isArabic ? "جنوب" : "SUD"}</text>
              <text x="72" y="218" textAnchor="middle" fill="var(--color-muted)" fontSize="10">{isArabic ? "غرب" : "OUEST"}</text>
              <text x="528" y="218" textAnchor="middle" fill="var(--color-muted)" fontSize="10">{isArabic ? "شرق" : "EST"}</text>
              {userLocation && blips.map((blip) => {
                const point = plotPoint(blip);
                const selected = selectedBlipKey === blip.key || hoveredBlipKey === blip.key;
                return (
                  <g key={"plot-" + blip.key} opacity={blip.opacity}
                    onMouseEnter={() => setHoveredBlipKey(blip.key)}
                    onMouseLeave={() => setHoveredBlipKey(null)}>
                    <title>{blip.label + " · " + statusLabel(blip) + " · " + bearingLabel(blip)}</title>
                    {isCoLocated(blip) && <circle cx={point[0]} cy={point[1]} r="11" fill="none" stroke="var(--color-danger)" strokeWidth="3" />}
                    {selected && <circle cx={point[0]} cy={point[1]} r="14" fill="none" stroke="var(--color-text)" strokeOpacity="0.75" strokeDasharray="2 3" />}
                    {blip.kind === "satellite"
                      ? <rect x={point[0] - 5} y={point[1] - 5} width="10" height="10" fill="var(--color-amber)" stroke="var(--color-page)" strokeWidth="1.5" transform={"rotate(45 " + point[0] + " " + point[1] + ")"} />
                      : <circle cx={point[0]} cy={point[1]} r={blip.kind === "verified" ? 6 : 5} fill={blip.kind === "verified" ? "var(--color-danger)" : "var(--color-page)"} stroke={blip.kind === "verified" ? "var(--color-danger)" : "var(--color-amber)"} strokeWidth="2" />}
                  </g>
                );
              })}
              {userLocation && <g>
                <circle cx="300" cy="214" r="18" fill="var(--color-phosphor)" fillOpacity="0.08" stroke="var(--color-phosphor)" strokeOpacity="0.28" />
                <circle cx="300" cy="214" r="6" fill="var(--color-phosphor)" stroke="var(--color-page)" strokeWidth="2" />
                <path d="M 300 185 L 300 198 M 271 214 L 284 214 M 316 214 L 329 214 M 300 230 L 300 243" stroke="var(--color-phosphor)" strokeWidth="1.4" />
              </g>}
              {!userLocation && <text x="300" y="218" textAnchor="middle" fill="var(--color-amber)" fontSize="14">{t.noLocation}</text>}
            </svg>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
              <p className="text-[10px] text-muted">{t.mapNote}</p>
              <span className="font-mono text-[10px] text-muted" dir="ltr">{t.projection}</span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-muted">
            <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-full bg-danger" />{isArabic ? "بلاغ مؤكد" : "Signalement vérifié"}</span>
            <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-full border-2 border-amber" />{isArabic ? "بلاغ قيد التحقق" : "En attente"}</span>
            <span className="inline-flex items-center gap-2"><span className="size-2.5 rotate-45 bg-amber" />{isArabic ? "رصد فضائي" : "Détection satellite"}</span>
            <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-full bg-phosphor" />{isArabic ? "موقعك" : "Votre position"}</span>
          </div>
        </section>

        <aside className="min-w-0 space-y-4 xl:col-span-4">
          <section className="border border-border bg-page p-3" aria-labelledby={radarId + "-scope-title"}>
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <h3 id={radarId + "-scope-title"} className="flex items-center gap-2 text-sm font-bold text-text"><Compass className="size-4 text-phosphor" aria-hidden="true" />{t.radarTitle}</h3>
                <p className="mt-1 text-[10px] text-muted">{t.radarSub}</p>
              </div>
              <span className="font-mono text-[10px] text-muted" dir="ltr">360°</span>
            </div>
            <svg viewBox="0 0 400 400" className="mx-auto block w-full max-w-[340px]" role="img"
              aria-label={isArabic ? "رادار تكتيكي" : "Radar tactique"} aria-describedby={radarId + "-description"}>
              <defs>
                <radialGradient id={radarId + "-scope-fill"}>
                  <stop offset="0%" stopColor="var(--color-phosphor)" stopOpacity="0.08" />
                  <stop offset="100%" stopColor="var(--color-phosphor)" stopOpacity="0.015" />
                </radialGradient>
                <radialGradient id={radarId + "-scope-sweep"}>
                  <stop offset="0%" stopColor="var(--color-phosphor)" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="var(--color-phosphor)" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx={RADAR_CX} cy={RADAR_CY} r={RADAR_RADIUS + 9} fill="var(--color-page)" stroke="var(--color-border)" strokeWidth="1.5" />
              <circle cx={RADAR_CX} cy={RADAR_CY} r={RADAR_RADIUS} fill={"url(#" + radarId + "-scope-fill)"} stroke="var(--color-phosphor)" strokeOpacity="0.42" />
              {ringKm.map((km) => <g key={km}><text x={RADAR_CX + 20} y={RADAR_CY - (km / RANGE_KM) * RADAR_RADIUS + 14} fill="var(--color-muted)" fontSize="12" direction="ltr">{km} km</text><circle cx={RADAR_CX} cy={RADAR_CY} r={(km / RANGE_KM) * RADAR_RADIUS} fill="none" stroke="var(--color-phosphor)" strokeOpacity={km === RANGE_KM ? 0.22 : 0.12} strokeDasharray={km === RANGE_KM ? "none" : "3 5"} /></g>)}
              <line x1={RADAR_CX - RADAR_RADIUS} y1={RADAR_CY} x2={RADAR_CX + RADAR_RADIUS} y2={RADAR_CY} stroke="var(--color-phosphor)" strokeOpacity="0.12" />
              <line x1={RADAR_CX} y1={RADAR_CY - RADAR_RADIUS} x2={RADAR_CX} y2={RADAR_CY + RADAR_RADIUS} stroke="var(--color-phosphor)" strokeOpacity="0.12" />
              {[0, 45, 90, 135, 180, 225, 270, 315].map((bearing) => {
                const start = polarPoint(bearing, RADAR_RADIUS - 4);
                const end = polarPoint(bearing, RADAR_RADIUS + 4);
                return <line key={bearing} x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]} stroke="var(--color-muted)" strokeOpacity="0.65" strokeWidth="1.2" />;
              })}
              {compassLabels.map(({ label, bearing }) => {
                const point = polarPoint(bearing, RADAR_RADIUS - 17);
                return <text key={label} x={point[0]} y={point[1] + 4} textAnchor="middle" fill="var(--color-text)" fontSize="11" fontWeight="700">{label}</text>;
              })}
              {spreadSectorPath && <path d={spreadSectorPath} fill="var(--color-amber)" fillOpacity="0.08" stroke="var(--color-amber)" strokeOpacity="0.28" strokeDasharray="4 4" />}
              <g style={{ transformOrigin: RADAR_CX + "px " + RADAR_CY + "px", animation: sweepActive ? "radar-sweep-hybrid 9s linear infinite" : "none" }} opacity={sweepActive ? 1 : 0.35}>
                <path d={"M " + RADAR_CX + " " + RADAR_CY + " L " + RADAR_CX + " " + (RADAR_CY - RADAR_RADIUS) + " A " + RADAR_RADIUS + " " + RADAR_RADIUS + " 0 0 1 " + (RADAR_CX + RADAR_RADIUS * 0.78) + " " + (RADAR_CY - RADAR_RADIUS * 0.63) + " Z"} fill={"url(#" + radarId + "-scope-sweep)"} />
                <line x1={RADAR_CX} y1={RADAR_CY} x2={RADAR_CX} y2={RADAR_CY - RADAR_RADIUS} stroke="var(--color-phosphor)" strokeOpacity="0.62" strokeWidth="1.4" />
              </g>
              {windArrow && <g stroke="var(--color-amber)" strokeWidth="2" opacity="0.9">
                <line x1={windArrow.x1} y1={windArrow.y1} x2={windArrow.x2} y2={windArrow.y2} />
                <circle cx={windArrow.x1} cy={windArrow.y1} r="3" fill="var(--color-amber)" stroke="none" />
              </g>}
              {blips.map((blip) => {
                const point = polarPoint(blip.bearing, (blip.distance / RANGE_KM) * RADAR_RADIUS);
                const selected = selectedBlipKey === blip.key || hoveredBlipKey === blip.key;
                return <g key={"scope-" + blip.key} opacity={blip.opacity}
                  onMouseEnter={() => setHoveredBlipKey(blip.key)}
                  onMouseLeave={() => setHoveredBlipKey(null)}>
                  <title>{blip.label + " · " + statusLabel(blip) + " · " + bearingLabel(blip)}</title>
                  {isCoLocated(blip) && <circle cx={point[0]} cy={point[1]} r="11" fill="none" stroke="var(--color-danger)" strokeWidth="3" />}
                  {selected && <circle cx={point[0]} cy={point[1]} r="12" fill="none" stroke="var(--color-text)" strokeDasharray="2 3" />}
                  {blip.kind === "satellite"
                    ? <rect x={point[0] - 4.5} y={point[1] - 4.5} width="9" height="9" fill="var(--color-amber)" stroke="var(--color-page)" strokeWidth="1.2" transform={"rotate(45 " + point[0] + " " + point[1] + ")"} />
                    : <circle cx={point[0]} cy={point[1]} r={blip.kind === "verified" ? 5.5 : 4.8} fill={blip.kind === "verified" ? "var(--color-danger)" : "var(--color-page)"} stroke={blip.kind === "verified" ? "var(--color-danger)" : "var(--color-amber)"} strokeWidth="2" />}
                </g>;
              })}
              {userLocation && <g>
                <circle cx={RADAR_CX} cy={RADAR_CY} r="18" fill="var(--color-phosphor)" fillOpacity="0.08" />
                <circle cx={RADAR_CX} cy={RADAR_CY} r="5.5" fill="var(--color-phosphor)" stroke="var(--color-text)" strokeWidth="1.4" />
              </g>}
              {oppositeFireHeading !== null && (() => {
                const point = polarPoint(oppositeFireHeading, RADAR_RADIUS * 0.9);
                return <g data-testid="opposite-reference"><circle cx={point[0]} cy={point[1]} r="3" fill="var(--color-amber)" fillOpacity="0.12" stroke="var(--color-amber)" strokeWidth="1.2" /><text x={point[0]} y={point[1] + 3.5} textAnchor="middle" fill="var(--color-amber)" fontSize="11">{oppositeFireHeading.toFixed(0)}°</text></g>;
              })()}
            </svg>
            <p id={radarId + "-description"} className="sr-only">
              {isArabic ? "رادار دائري بحلقات مترية. يمكن اختيار الهدف من قائمة الأهداف لعرض المسافة والسمت." : "Radar circulaire à anneaux métriques. Sélectionnez une cible dans la liste pour afficher sa distance et son relèvement."}
            </p>
            {spreadSectorPath && <p className="flex items-start gap-2 border-t border-border px-2 py-2 text-[10px] leading-relaxed text-amber">
              <span className="mt-1 size-2.5 shrink-0 border border-dashed border-amber bg-amber/10" aria-hidden="true" />
              <span>{isArabic
                ? "القطاع المظلل مرجع لاتجاه دفع الرياح فقط — ليس توقعاً لانتشار الحريق ولا مساراً للإخلاء."
                : "Le secteur ombré indique uniquement la direction vers laquelle le vent pousse l’air — ce n’est ni une prévision de propagation du feu ni un itinéraire d’évacuation."}</span>
            </p>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[10px] text-muted">
              <span>{isArabic ? "الكنس" : "Balayage"}</span>
              <Badge role="status" tone={sweepActive ? "success" : "neutral"} className="rounded-sm px-2 py-0.5 text-[10px]">{sweepActive ? (isArabic ? "نشط" : "Actif") : (isArabic ? "متوقف" : "En pause")}</Badge>
              <span className="font-mono" dir="ltr">7.5 · 15 · 22.5 · 30 km</span>
            </div>
          </section>

          <section className="border border-border bg-page p-3" aria-labelledby={radarId + "-weather-title"}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 id={radarId + "-weather-title"} className="flex items-center gap-2 text-sm font-bold text-text"><Wind className="size-4 text-amber" aria-hidden="true" />{t.weather}</h3>
              <Badge tone={windFresh ? "success" : "neutral"} className="rounded-sm px-2 py-0.5 text-[10px]">{windFresh ? (isArabic ? "حديث" : "Récent") : (isArabic ? "غير متاح" : "Indisponible")}</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="border border-border bg-panel p-2">
                <p className="text-[10px] text-muted">{t.surfaceWind}</p>
                <p className="mt-1 font-mono text-sm font-bold text-amber" dir="ltr">{windFresh && wind ? wind.speed + " km/h" : "—"}</p>
                <p className="text-[10px] text-muted">{windFresh ? windDirectionLabel : "—"}</p>
              </div>
              <div className="border border-border bg-panel p-2">
                <p className="text-[10px] text-muted">{t.temperature}</p>
                <p className="mt-1 font-mono text-sm font-bold text-text" dir="ltr">{windFresh && wind ? wind.temperature + "°C" : "—"}</p>
                <p className="text-[10px] text-muted">{t.updated}{windFresh && wind ? " · " + new Date(wind.observedAtMs).toISOString().slice(11, 16) + " UTC" : ""}</p>
              </div>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              {windFresh && wind
                ? (isArabic ? "اتجاه الرياح من " + getDirectionName(wind.direction) + "؛ مؤشر جهة القدوم يوضح مصدر الرياح." : "Vent venant du " + getDirectionName(wind.direction) + "; l’indicateur de provenance montre son origine.")
                : (isArabic ? "لا توجد قراءة رياح حديثة؛ تم إيقاف مؤشر الرياح والمسح الحركي." : "Aucune lecture récente du vent; le vecteur et le balayage animé sont suspendus.")}
            </p>
          </section>

          <section className="border-s-2 border-danger bg-panel p-3">
            <div className="flex items-center gap-2 text-xs font-bold text-danger"><Flame className="size-4" aria-hidden="true" />{t.nearest}</div>
            {closestFire ? <div className="mt-2 space-y-1">
              <p className="text-sm font-bold text-text">{closestFire.label}</p><Badge>{statusLabel(closestFire)}</Badge>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-text" dir="ltr">
                <span>{closestFire.distance.toFixed(1)} km</span><span>{bearingLabel(closestFire)}</span>
              </div>
              <p className="text-[10px] text-muted">{formatAge(closestFire.timestamp, nowMs, isArabic)}</p>
            </div> : <p className="mt-2 text-xs text-muted">{userLocation ? t.noTargets : t.noLocation}</p>}
            {oppositeFireHeading !== null && <p className="mt-2 border-t border-border pt-2 text-[10px] leading-relaxed text-amber">
              {isArabic
                ? "الاتجاه المعاكس لأقرب مصدر: " + getDirectionName(oppositeFireHeading) + " — مرجع هندسي فقط، وليس مسار إخلاء."
                : "Direction opposée à la source la plus proche : " + getDirectionName(oppositeFireHeading) + " — repère géométrique uniquement, pas un itinéraire d’évacuation."}
            </p>}
          </section>
        </aside>
      </div>

      <section className="border-t border-border bg-page/60 px-3 py-4 sm:px-4" aria-labelledby={radarId + "-targets-title"}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id={radarId + "-targets-title"} className="flex items-center gap-2 text-sm font-bold text-text"><Target className="size-4 text-phosphor" aria-hidden="true" />{t.targetList}</h3>
            <p className="mt-1 text-[10px] text-muted">{t.selectTarget}</p>
          </div>
          <span className="font-mono text-xs text-muted" dir="ltr">{allBlips.length.toString().padStart(2, "0")} / 30 km</span>
        </div>

        <p className="mb-2 text-xs text-muted">{t.criteria}</p>
        {Object.values(excluded).some(count => count > 0) && <p className="mb-2 text-xs text-muted">{isArabic ? "مستبعدة (قد تتداخل الأسباب): حالة / إحداثيات / وقت / ثقة: " : "Exclusions (raisons cumulables) : statut / coordonnées / heure / confiance : "}{excluded.status} / {excluded.coordinates} / {excluded.time} / {excluded.confidence}</p>}
        {allBlips.length > MAX_TARGETS && <p role="status" className="mb-2 text-xs text-amber">+{allBlips.length - MAX_TARGETS} {isArabic ? "هدف آخر ضمن النطاق" : "autres cibles dans le rayon"}</p>}
        {blips.length > 0 ? <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {blips.map((blip) => <Button
            key={blip.key}
            variant={selectedBlipKey === blip.key ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setSelectedBlipKey(blip.key)}
            onFocus={() => setSelectedBlipKey(blip.key)}
            aria-label={blip.label + " · " + statusLabel(blip) + " · " + formatAge(blip.timestamp, nowMs, isArabic) + " · " + blip.distance.toFixed(1) + " km · " + bearingLabel(blip) + (blip.confidence !== undefined ? " · " + blip.confidence + "%" : "")}
            aria-pressed={selectedBlipKey === blip.key}
            className="min-h-[58px] w-full justify-start gap-3 border border-border bg-panel px-3 py-2 text-start"
          >
            <span className={"flex size-8 shrink-0 items-center justify-center border " +
              (blip.kind === "verified" ? "border-danger/40 bg-danger/10 text-danger" : "border-amber/40 bg-amber/10 text-amber")}>
              {blip.kind === "satellite" ? <Satellite className="size-4" /> : blip.kind === "verified" ? <Flame className="size-4" /> : <Activity className="size-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold text-text">{blip.label}</span>
              <span className="mt-1 block text-[10px] text-muted">{statusLabel(blip)} · {formatAge(blip.timestamp, nowMs, isArabic)}{blip.confidence !== undefined ? " · " + blip.confidence + "%" : ""}</span>
            </span>
            <span className="shrink-0 text-end font-mono text-[11px] text-text" dir="ltr">
              {blip.distance.toFixed(1)} km<span className="mt-1 block text-[10px] text-muted">{bearingLabel(blip)}</span>
            </span>
          </Button>)}
        </div> : <div className="border border-dashed border-border px-4 py-8 text-center">
          <ShieldCheck className="mx-auto size-6 text-muted" aria-hidden="true" />
          <p className="mt-2 text-xs font-bold text-text">{userLocation ? t.noTargets : t.noLocation}</p>
          <p className="mt-1 text-[10px] text-muted">
            {isArabic ? "عدم ظهور أهداف لا يثبت خلو المنطقة من الخطر؛ تحقق من الخريطة والمصادر الرسمية." : "L’absence de cible affichée ne prouve pas l’absence de danger; consultez la carte et les sources officielles."}
          </p>
        </div>}

        {focusedBlip && <div role="status" aria-live="polite" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border border-phosphor/25 bg-panel px-3 py-2 text-xs">
          <span className="font-bold text-phosphor">{isArabic ? "الهدف المحدد" : "Cible sélectionnée"}</span>
          <span className="text-text">{focusedBlip.label} · {statusLabel(focusedBlip)}{focusedBlip.confidence !== undefined ? " · " + focusedBlip.confidence + "%" : ""}</span>
          <span className="font-mono text-muted" dir="ltr">{focusedBlip.distance.toFixed(1)} km · {bearingLabel(focusedBlip)}</span>
        </div>}
      </section>

      <footer className="grid grid-cols-1 gap-2 border-t border-border bg-page px-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center sm:px-4">
        <div className="flex items-start gap-2 text-[10px] leading-relaxed text-muted">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber" aria-hidden="true" />
          <div><p className="font-bold text-text">{t.limits}</p><p>{t.limitText}</p></div>
        </div>
        <p className="text-[10px] font-bold text-amber sm:max-w-[190px] sm:text-end">{t.official}</p>
      </footer>
    </Card>
  );
}
