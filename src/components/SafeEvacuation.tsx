import { emergencyContactsForLocation } from "../utils/emergency";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { getCartoKey, cartoUrl } from "../lib/basemap";
import L from "leaflet";
import { Map as MapIcon, Navigation2, ShieldCheck, AlertTriangle, Car, Compass, Activity, Flame } from "lucide-react";
import { Report, SatelliteHotspot } from "../types";
import { haversineKm, minDistanceToPolylineKm } from "../utils/geo";
import { isFreshThreatTimestamp } from "../utils/threats";
import { useLiveEvents } from "../utils/live";
import { useNowTick } from "../hooks/useNowTick";
import { Badge } from "./ui/Badge";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";

interface SafeEvacuationProps {
  lang: "ar" | "fr";
  userLocation: { lat: number; lng: number } | null;
  reports?: Report[];
  satellites?: SatelliteHotspot[];
}

interface SafeZone {
  id: string;
  nameAr: string;
  nameFr: string;
  capacity: number;
  lat: number;
  lng: number;
  hasMedical: boolean;
  isActive?: boolean;
}

type LngLat = [number, number];

/**
 * v1.0.4 rewrite ("هل أنت متأكد أنها تشتغل؟" — the owner was right to doubt).
 * The old page only asked OSRM for a DISTANCE (overview=false) and drew
 * nothing: "مسارات الإخلاء" was a distance calculator without a map.
 *
 * Now:
 *  - OSRM returns the REAL road geometry (overview=full, geojson) which is
 *    drawn as a Leaflet polyline on a proper base map, with the user, the
 *    chosen center and nearby fire sources as markers
 *  - every road *segment* is checked against fused fire sources
 *    (verified/pending reports + FIRMS hotspots >= 70%): if the road passes
 *    within FIRE_PROXIMITY_ALERT_KM of a fire, a loud warning is shown
 *  - offline/failure fallback stays an honestly-labelled straight-line
 *    estimate (no fake route is drawn in that case)
 */
export default function SafeEvacuation({ lang, userLocation, reports = [], satellites = [] }: SafeEvacuationProps) {
  const isArabic = lang === "ar";
  const threatFreshnessTick = useNowTick(30_000);
  const [isCalculating, setIsCalculating] = useState(false);
  const [activeRoute, setActiveRoute] = useState<SafeZone | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [zones, setZones] = useState<SafeZone[]>([]);
  const [routeInfo, setRouteInfo] = useState<{ distanceKm: number; durationMin: number; source: "osrm" | "estimate" } | null>(null);
  const [routeGeometry, setRouteGeometry] = useState<LngLat[] | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [zonesStatus, setZonesStatus] = useState<"loading" | "ready" | "fallback">("loading");
  // Fix 26 (EVAC-2): a dedicated notice for a centre that was deactivated
  // or removed while this page was open — distinct from routeError, which
  // carries OSRM-failure text; the two messages must never share one slot.
  const [zonesNotice, setZonesNotice] = useState<string | null>(null);
  // Fix 26 (EVAC-2): sequence guard against overlapping zone loads (the
  // house pattern — cf. the teams loader's ARC-W1 seq guard) and a ref
  // mirror of the current list, because handleCalculateRoute closes over
  // the render-time `zones` and must check the list as it stands now.
  const zonesSeqRef = useRef(0);
  const zonesRef = useRef<SafeZone[]>([]);

  // ---- Leaflet map (always mounted under the state overlays) ---------------
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const zoomedRef = useRef(false);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: userLocation ? [userLocation.lat, userLocation.lng] : [35.5, 5.0],
      zoom: userLocation ? 12 : 6,
      zoomControl: true,
      attributionControl: true,
    });
    // v2.1.0: off CARTO (anonymous clients get "API KEY REQUIRED" watermark
    // tiles now) — standard keyless OSM raster keeps roads + labels readable
    // for an evacuation run.
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current = osm;
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // v2.1.1: if the server carries a CARTO basemap key (Render env
    // CARTO_BASEMAP_KEY → GET /api/config), upgrade to the keyed voyager
    // style. Until a key is confirmed live the keyless OSM layer above stays
    // — the watermark era can never return by default, key or no key.
    let basemapSwapDisposed = false;
    getCartoKey().then((key) => {
      if (basemapSwapDisposed || !key) return;
      const live = mapRef.current;
      if (!live) return;
      const voyager = L.tileLayer(cartoUrl("voyager", key), {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: "abcd",
        maxZoom: 19,
      });
      voyager.addTo(live);
      if (tileLayerRef.current) live.removeLayer(tileLayerRef.current);
      tileLayerRef.current = voyager;
    });

    // Continuous size sync — the one-shot timeout pattern left grey maps when
    // the container mounted hidden or resized (same lesson as InteractiveMap).
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => map.invalidateSize()) : null;
    ro?.observe(container);

    return () => {
      basemapSwapDisposed = true;
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      tileLayerRef.current = null;
      zoomedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fused fire sources near the evacuation theatre (used for markers and the
  // route-proximity check). Same admission rule as the tactical radar.
  const fireSources = useMemo(() => {
    const list: { lat: number; lng: number; label: string }[] = [];
    for (const r of reports) {
      if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
      if (r.status !== "verified" && r.status !== "pending") continue;
      // Fix 25 (D3): same freshness gate as the radar (RAD-3) — a stale
      // report must not trigger a false red warning for a fire long gone.
      if (!isFreshThreatTimestamp(r.timestamp)) continue;
      list.push({ lat: r.lat, lng: r.lng, label: r.locationName || (isArabic ? "بلاغ حريق" : "Signalement") });
    }
    for (const s of satellites) {
      if (s.confidence < 70 || !Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
      // Fix 25 (D3): same freshness gate as the radar (RAD-3).
      if (!isFreshThreatTimestamp(s.scanTime)) continue;
      list.push({ lat: s.lat, lng: s.lng, label: isArabic ? `نقطة ساخنة (${s.satellite})` : `Point chaud (${s.satellite})` });
    }
    return list;
  }, [reports, satellites, isArabic, threatFreshnessTick]);

  // How close does the active route pass to any fire? Null = no route.
  // Fix 25 (EVAC-1): every road SEGMENT is measured, not every 4th vertex —
  // the old stride skipped the destination (and any fire between sampled
  // vertices), reporting ~2.7 km for a fire sitting exactly on the road.
  const routeFireProximityKm = useMemo<number | null>(() => {
    if (!routeGeometry || routeGeometry.length === 0 || fireSources.length === 0) return null;
    let min = Infinity;
    for (const f of fireSources) {
      const d = minDistanceToPolylineKm(routeGeometry, f.lat, f.lng);
      if (d < min) min = d;
    }
    return Number.isFinite(min) ? min : null;
  }, [routeGeometry, fireSources]);

  const FIRE_PROXIMITY_ALERT_KM = 2.5;

  // Redraw the route layer whenever geometry / fires / selection change.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    for (const f of fireSources) {
      const inTheatre = !userLocation || haversineKm(userLocation.lat, userLocation.lng, f.lat, f.lng) <= 60;
      if (!inTheatre) continue;
      L.marker([f.lat, f.lng], {
        icon: L.divIcon({
          className: "",
          // R-31: A diamond marks the fire location without a platform-dependent emoji glyph.
          // The sr-only label names the interactive marker (axe aria-command-name):
          // the shape div alone has no text content.
          html: '<div aria-hidden="true" style="width:14px;height:14px;transform:rotate(45deg);background:#ef4444;border:2px solid #fff;box-shadow:0 0 8px rgba(239,68,68,.9)"></div><span class="sr-only">' + (isArabic ? "حريق" : "Feu") + "</span>",
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        }),
      }).addTo(layer);
    }

    if (userLocation) {
      L.circleMarker([userLocation.lat, userLocation.lng], {
        radius: 7, color: "#ffffff", weight: 2, fillColor: "#0ea5e9", fillOpacity: 1,
      }).addTo(layer).bindTooltip(isArabic ? "موقعك" : "Votre position");
    }

    if (activeRoute) {
      L.marker([activeRoute.lat, activeRoute.lng], {
        icon: L.divIcon({
          className: "",
          // R-31: A square marks shelter locations with a stable tactical shape.
          // The sr-only label names the interactive marker (axe aria-command-name):
          // the shape div alone has no text content.
          html: '<div aria-hidden="true" style="width:16px;height:16px;background:#10b981;border:2px solid #fff;box-shadow:0 0 8px rgba(16,185,129,.9)"></div><span class="sr-only">' + (isArabic ? activeRoute.nameAr : activeRoute.nameFr) + "</span>",
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
      }).addTo(layer).bindTooltip(isArabic ? activeRoute.nameAr : activeRoute.nameFr);
    }

    if (routeGeometry && routeGeometry.length > 1 && activeRoute) {
      const latlngs = routeGeometry.map(([lng, lat]) => [lat, lng] as [number, number]);
      L.polyline(latlngs, { color: "#10b981", weight: 5, opacity: 0.9 }).addTo(layer);
      L.polyline(latlngs, { color: "#ffffff", weight: 1.5, opacity: 0.5, dashArray: "6 8" }).addTo(layer);
      const group = L.featureGroup([...layer.getLayers()]);
      if (!zoomedRef.current) {
        map.fitBounds(group.getBounds(), { padding: [28, 28] });
        zoomedRef.current = true;
      }
    } else if (userLocation && !zoomedRef.current) {
      // Only the FIRST paint centers on the user — later fire-list refreshes
      // (15 s polling) must never yank the map back while the user pans.
      map.setView([userLocation.lat, userLocation.lng], 12);
      zoomedRef.current = true;
    }
  }, [routeGeometry, activeRoute, fireSources, userLocation, isArabic]);

  // Fix 26 (EVAC-2): the zone load, extracted so the mount effect, the
  // live-event subscription and the polling backstop all share one
  // guarded loader. The client-side `isActive !== false` filter stays as
  // defence in depth — the public GET already filters server-side.
  const loadZones = useCallback(async () => {
    const seq = ++zonesSeqRef.current;
    try {
      const res = await fetch("/api/safezones");
      if (!res.ok) throw new Error("bad status");
      const data = await res.json();
      if (seq !== zonesSeqRef.current) return;
      if (Array.isArray(data) && data.length > 0) {
        setZones(data.filter((z: SafeZone) => z.isActive !== false));
        setZonesStatus("ready");
      } else {
        setZones([]);
        setZonesStatus("fallback");
      }
    } catch {
      if (seq !== zonesSeqRef.current) return;
      // Fix 26 review (Major M1): a failed REFRESH must not wipe the list.
      // The mount-only fallback used to empty the zones on any failure —
      // harmless at mount, but loadZones now runs on every event and every
      // 60 s poll, so one network blip or 500 emptied the list, the [zones]
      // effect cleared the active route, and the notice falsely claimed the
      // centre was deactivated (and the next successful poll never restored
      // the route). Keep the old list; the "fallback" status still shows
      // the honest "couldn't verify" banner. Only the first load — when
      // there is no list yet — clears to empty.
      if (zonesRef.current.length === 0) setZones([]);
      setZonesStatus("fallback");
    }
  }, []);

  // Fix 26b (watch Major 4666538069): a centre is identified by id AND
  // destination — an admin can move a centre keeping its id (PUT validates
  // the full schema incl. lat/lng and broadcasts safezones:changed), and
  // routing to the old coordinates would send a citizen to the wrong
  // place. All three revalidation points compare both.
  const zoneState = (zone: SafeZone): "ok" | "gone" | "moved" => {
    const current = zonesRef.current.find((z) => z.id === zone.id);
    if (!current) return "gone";
    if (current.lat !== zone.lat || current.lng !== zone.lng) return "moved";
    return "ok";
  };

  // (existing) load safe zones from the admin-managed Firestore collection
  useEffect(() => {
    loadZones();
  }, [loadZones]);

  // Fix 26 (EVAC-2): every mutation clears the server cache BEFORE it
  // broadcasts, so a refetch on the event always reads fresh data — no
  // debounce is needed (the poll hook's 3 s trailing delay exists because
  // fetchData is heavy; a zones refetch is one small GET).
  useLiveEvents((event) => {
    if (event.type === "safezones:changed") loadZones();
  });

  // Fix 26 (EVAC-2): 60 s polling backstop — bounds staleness to ~60 s if
  // the socket is dead. Same interval as the server's zone TTL, so a poll
  // never serves data older than the server's own freshness bound.
  useEffect(() => {
    const timer = setInterval(loadZones, 60_000);
    return () => clearInterval(timer);
  }, [loadZones]);

  // Fix 26 (EVAC-2): if the active route's centre is no longer listed, or
  // has moved (Fix 26b: same id, new coordinates — the destination itself
  // changed), clear the route (marker, polyline, summary, voice) and say
  // why. The effect is a no-op in every other case — selecting a zone does
  // not change `zones`, so it cannot loop.
  useEffect(() => {
    zonesRef.current = zones;
    if (!activeRoute) return;
    const state = zoneState(activeRoute);
    if (state === "ok") return;
    setActiveRoute(null);
    setRouteInfo(null);
    setRouteGeometry(null);
    // Fix 26 review (Nit N1): clear the route error too — the stale
    // "values below are an estimate" warning otherwise lingers in the
    // empty-state overlay after the route is gone.
    setRouteError(null);
    // Fix 26b (watch Major 4666538087): stop the voice summary here — its
    // stop button lives inside the route summary block and unmounts with
    // the route, so without this the citizen keeps hearing the old
    // destination with no way to stop it from this view (onend/onerror
    // only reset on a natural end; the only other cancel is the component
    // unmount cleanup).
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setZonesNotice(
      state === "moved"
        ? isArabic
          ? "تم نقل مركز الإخلاء هذا : أُلغي المسار إليه."
          : "Ce centre d'évacuation a été déplacé : l'itinéraire a été annulé."
        : isArabic
          ? "تم إلغاء تنشيط مركز الإخلاء هذا أو إزالته : أُلغي المسار إليه."
          : "Ce centre d'évacuation a été désactivé ou supprimé : l'itinéraire a été annulé."
    );
  }, [zones, activeRoute, isArabic]);

  // Real compass heading via device orientation. No synthetic heading is shown
  // when the browser/device does not expose a compass signal.
  useEffect(() => {
    const onOrientation = (e: DeviceOrientationEvent) => {
      const webkitEvent = e as DeviceOrientationEvent & { webkitCompassHeading?: number | null };
      let deg: number | null = null;
      if (webkitEvent.webkitCompassHeading !== undefined && webkitEvent.webkitCompassHeading !== null) {
        deg = webkitEvent.webkitCompassHeading;
      } else if (e.alpha !== null) {
        deg = 360 - e.alpha;
      }
      if (deg !== null) {
        setHeading(Math.round(deg));
      }
    };
    window.addEventListener("deviceorientation", onOrientation);
    return () => {
      window.removeEventListener("deviceorientation", onOrientation);
    };
  }, []);

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const handleCalculateRoute = async (zone: SafeZone) => {
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    if (!userLocation) {
      setRouteError(isArabic ? "لا يمكن حساب المسافة قبل تحديد موقعك." : "Votre position est nécessaire pour calculer la distance.");
      setActiveRoute(null);
      setRouteInfo(null);
      setRouteGeometry(null);
      return;
    }
    // Fix 26 (EVAC-2): refuse a click on a zone that is no longer listed.
    // The button disappears once the list refreshes, so this bites only in
    // the in-flight window — but that window is exactly when a citizen can
    // still be routed to a dead centre. Fix 26b: a moved centre (same id,
    // new coordinates) is refused the same way.
    const clickState = zoneState(zone);
    if (clickState !== "ok") {
      setZonesNotice(
        clickState === "moved"
          ? isArabic
            ? "تم نقل مركز الإخلاء هذا : اختر مركزًا آخر."
            : "Ce centre d'évacuation a été déplacé : choisissez un autre centre."
          : isArabic
            ? "تم إلغاء تنشيط مركز الإخلاء هذا أو إزالته : اختر مركزًا آخر."
            : "Ce centre d'évacuation a été désactivé ou supprimé : choisissez un autre centre."
      );
      return;
    }
    setIsCalculating(true);
    setActiveRoute(null);
    setRouteInfo(null);
    setRouteGeometry(null);
    setRouteError(null);
    zoomedRef.current = false;

    const from = userLocation;
    let distanceKm = haversineKm(from.lat, from.lng, zone.lat, zone.lng);
    let durationMin = Math.max(1, Math.round(distanceKm / 0.6));
    let source: "osrm" | "estimate" = "estimate";
    let geometry: LngLat[] | null = null;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);

    try {
      // v1.0.4: overview=full + geojson — we need the REAL road geometry to
      // draw the route and check it against fire sources, not just a number.
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${zone.lng},${zone.lat}?overview=full&geometries=geojson`,
        { signal: controller.signal }
      );
      if (res.ok) {
        const data = await res.json();
        const route = data?.routes?.[0];
        if (route?.distance) {
          distanceKm = Math.round((route.distance / 1000) * 10) / 10;
          durationMin = Math.max(1, Math.round(route.duration / 60));
          source = "osrm";
          const coords = route?.geometry?.coordinates;
          if (Array.isArray(coords) && coords.length > 1) {
            geometry = coords as LngLat[];
          }
        }
      }
    } catch {
      // OSRM unreachable — keep a clearly labelled straight-line estimate and
      // NO drawn route (an invented line on a map would be a lie).
    } finally {
      window.clearTimeout(timeout);
    }
    // Fix 26 (EVAC-2): a refresh can land DURING the OSRM call — the
    // [zones] effect cannot clear a route that was never set (it was nulled
    // at the top of this handler), so re-check here, before the post-fetch
    // setActiveRoute resurrects a centre the refresh just removed. Fix 26b:
    // a centre moved mid-calculation (same id, new coordinates) is refused
    // the same way — activating the captured old `zone` object would route
    // to the old destination.
    const postState = zoneState(zone);
    if (postState !== "ok") {
      setIsCalculating(false);
      setZonesNotice(
        postState === "moved"
          ? isArabic
            ? "تم نقل مركز الإخلاء هذا أثناء حساب المسار : اختر مركزًا آخر."
            : "Ce centre d'évacuation a été déplacé pendant le calcul : choisissez un autre centre."
          : isArabic
            ? "تم إلغاء تنشيط مركز الإخلاء هذا أو إزالته أثناء حساب المسار : اختر مركزًا آخر."
            : "Ce centre d'évacuation a été désactivé ou supprimé pendant le calcul : choisissez un autre centre."
      );
      return;
    }
    setIsCalculating(false);
    setActiveRoute(zone);
    setZonesNotice(null);
    setRouteInfo({ distanceKm, durationMin, source });
    setRouteGeometry(source === "osrm" ? geometry : null);
    if (source === "estimate") {
      setRouteError(
        isArabic
          ? "تعذر الوصول لخدمة الطرق : القيم أدناه تقدير خط مستقيم وليست طريقًا حقيقيًا."
          : "Service routier indisponible : les valeurs ci-dessous sont une estimation à vol d'oiseau, pas une route réelle."
      );
    }
  };

  const startVoiceNavigation = (zone: SafeZone) => {
    if (!("speechSynthesis" in window)) {
      alert(isArabic ? "الملاحة الصوتية غير مدعومة في متصفحك." : "Navigation vocale non supportée par votre navigateur.");
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const dist = routeInfo?.distanceKm;
    if (dist === undefined) {
      setRouteError(isArabic ? "احسب المسافة أولًا بعد تحديد موقعك." : "Calculez d'abord la distance après avoir autorisé votre position.");
      return;
    }
    const proximityLine =
      routeFireProximityKm !== null && routeFireProximityKm < FIRE_PROXIMITY_ALERT_KM
        ? isArabic
          ? `تنبيه: المسار يقترب من نقطة حريق على بعد أقل من ${routeFireProximityKm.toFixed(1)} كيلومتر.`
          : `Alerte : l'itinéraire passe à moins de ${routeFireProximityKm.toFixed(1)} kilomètre d'un feu.`
        : "";
    const steps = isArabic
      ? [
          // Fix 36 (EVAC-3): on the estimate path no road was ever drawn — the
          // first spoken sentence must say so, because a listener never sees
          // the small-print disclosure.
          routeInfo?.source === "osrm"
            ? "تم حساب مسار طريق حقيقي."
            : "تم حساب تقدير خط مستقيم : لا توجد طريق مرسومة على الخريطة.",
          `الوجهة ${zone.nameAr} على بعد حوالي ${Math.round(dist)} كيلومتر.`,
          proximityLine,
          "هذه الصفحة لا تؤكد أن الطريق آمن من الحريق.",
          "اتبع تعليمات الحماية المدنية واللافتات الرسمية في الميدان.",
        ].filter(Boolean)
      : [
          routeInfo?.source === "osrm"
            ? "Un itinéraire routier réel a été calculé."
            : "Une estimation à vol d'oiseau a été calculée : aucune route n'est tracée sur la carte.",
          `La destination ${zone.nameFr} est à environ ${Math.round(dist)} kilomètres.`,
          proximityLine,
          "Cette page ne confirme pas que la route est sûre face à l'incendie.",
          "Suivez les consignes officielles et la signalisation sur le terrain.",
        ].filter(Boolean);
    const utterance = new SpeechSynthesisUtterance(steps.join(" "));
    utterance.lang = isArabic ? "ar-SA" : "fr-FR";
    utterance.rate = 1;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
    setIsSpeaking(true);
  };

  const routeNearFire = routeFireProximityKm !== null && routeFireProximityKm < FIRE_PROXIMITY_ALERT_KM;

  return (
    <section lang={lang} dir={isArabic ? "rtl" : "ltr"} className="w-full min-w-0 bg-panel p-5 text-foreground flex flex-col">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start border-b border-border pb-4 mb-4 gap-4">
        <div className="flex items-center gap-3">
          <div className="shrink-0 text-muted">
            <Compass className="h-6 w-6" />
          </div>
          <div>
            <h2 className="font-bold text-lg text-foreground flex flex-wrap items-center gap-2">
              {isArabic ? "مسارات الإخلاء على الطرق الحقيقية" : "Itinéraires d'Évacuation (réseau routier réel)"}
              <span className="bg-elevated text-foreground text-xs px-2 py-0.5 rounded border border-border">OSRM</span>
            </h2>
            <p className="text-xs text-muted mt-1">
              {isArabic
                ? "مسار طريق حقيقي مرسوم على الخريطة + فحص تقارب نقاط الحرائق؛ سلامة الطريق النهائية تتحقق في الميدان فقط."
                : "Itinéraire routier réel tracé sur la carte + vérification de proximité des feux ; la sécurité finale se vérifie sur le terrain."}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6 flex-1 min-h-0">

        {/* Safe Zones List */}
        <div className="min-w-0 flex flex-col">
          <h3 className="text-sm font-bold text-foreground mb-4 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-foreground" />
            {isArabic ? "مراكز الإخلاء المُبلّغ عنها" : "Centres d'évacuation signalés"}
          </h3>

          {zonesStatus === "fallback" && (
            <Alert
              title={isArabic
                ? "تعذر التحقق من حالة مراكز الإخلاء حاليًا. لا تعتبر أي مركز آمنًا أو مفتوحًا دون تأكيد رسمي."
                : "Impossible de vérifier l'état actuel des centres d'évacuation. Ne considérez aucun centre comme ouvert ou sûr sans confirmation officielle."}
              className="mb-3 border-amber bg-elevated p-2 text-xs leading-relaxed text-amber"
            />
          )}

          {/* Fix 26 (EVAC-2): a centre deactivated/removed while this page
              was open : the route to it was cancelled, or the click was refused. */}
          {zonesNotice && (
            <Alert title={zonesNotice} className="mb-3 border-amber bg-elevated p-2 text-xs leading-relaxed text-amber" />
          )}

          <div className="flex-1 space-y-3">
            {zones.length === 0 && zonesStatus !== "loading" && (
              <p className="text-xs text-muted text-center py-4">
                {isArabic ? "لا توجد مراكز مسجلة بعد : يمكن للمشرف إضافتها من لوحة التحكم." : "Aucun centre enregistré : un administrateur peut en ajouter depuis le panneau."}
              </p>
            )}
            {zones.map((zone) => {
              const zoneDistance = userLocation
                ? haversineKm(userLocation.lat, userLocation.lng, zone.lat, zone.lng)
                : null;

              return (
                <section key={zone.id} className={`border-s-2 ps-3 py-3 transition-colors ${
                    activeRoute?.id === zone.id
                    ? "border-phosphor"
                    : "border-border"
                  }`}>
                  <div className="flex flex-wrap justify-between items-start gap-2 mb-2">
                    <h4 className="text-sm font-bold text-foreground">{isArabic ? zone.nameAr : zone.nameFr}</h4>
                    <span className="text-xs font-mono text-foreground bg-elevated px-1.5 py-0.5 rounded">
                      {zoneDistance === null ? (isArabic ? "الموقع غير متاح" : "Position indisponible") : `${zoneDistance.toFixed(1)} km`}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted mb-3">
                    <span className="flex items-center gap-1">
                      <Activity className="h-3 w-3" />
                      {isArabic ? `السعة المسجلة ${zone.capacity.toLocaleString()} شخص` : `Capacité déclarée ${zone.capacity.toLocaleString()} pers`}
                    </span>
                    {zone.hasMedical && (
                      <span className="flex items-center gap-1 text-foreground">
                        <ShieldCheck className="h-3 w-3" />
                        {isArabic ? "نقطة طبية" : "Point Médical"}
                      </span>
                    )}
                  </div>

                  <Button
                    variant="secondary"
                    onClick={() => handleCalculateRoute(zone)}
                    disabled={isCalculating}
                    className={`min-h-11 min-w-11 w-full py-2 rounded-sm text-xs font-bold transition-colors flex items-center justify-center gap-2 ${
                    activeRoute?.id === zone.id
                    ? "border-phosphor bg-phosphor text-on-semantic hover:bg-text"
                    : "border-control-border bg-panel hover:bg-hover text-foreground"
                  }`}
                  >
                    {isCalculating && activeRoute?.id !== zone.id ? (
                      <span>{isArabic ? "جاري حساب المسار..." : "Calcul de l'itinéraire..."}</span>
                    ) : activeRoute?.id === zone.id ? (
                      <>
                        <Navigation2 className="h-3 w-3" />
                        {/* Fix 36 (EVAC-3): on estimate no polyline is drawn at
                            all, so the button must not claim an active route
                            "on the map". */}
                        {routeInfo?.source === "osrm"
                          ? isArabic
                            ? "المسار نشط على الخريطة"
                            : "Itinéraire actif sur la carte"
                          : isArabic
                            ? "التقدير محسوب"
                            : "Estimation calculée"}
                      </>
                    ) : (
                      <>
                        <MapIcon className="h-3 w-3" />
                        {isArabic ? "اعرض مسار الطريق" : "Tracer l'itinéraire routier"}
                      </>
                    )}
                  </Button>
                </section>
              );
            })}
          </div>
        </div>

        {/* Map + Navigation Panel */}
        <div className="min-w-0 flex flex-col relative overflow-hidden">

          {/* THE MAP — always mounted; state overlays sit above it */}
          <div className="relative flex-1 min-h-[300px] rounded-sm overflow-hidden border border-border">
            <div ref={mapContainerRef} className="absolute inset-0 z-[1]" />

            {isCalculating && (
              <div className="absolute inset-0 z-[20] bg-panel flex flex-col items-center justify-center opacity-95 text-foreground gap-4">
                <div className="relative">
                  <div className="h-12 w-12 border-2 border-border border-t-phosphor rounded-full animate-spin motion-reduce:animate-none"></div>
                  <Compass className="h-6 w-6 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-foreground" />
                </div>
                <p className="text-sm font-bold">
                  {isArabic ? "جاري حساب مسار الطريق الحقيقي..." : "Calcul de l'itinéraire routier réel..."}
                </p>
              </div>
            )}

            {!isCalculating && !activeRoute && (
              <div className="absolute inset-0 z-[20] bg-panel flex flex-col items-center justify-center text-foreground gap-3 p-6 text-center">
                <MapIcon className="h-12 w-12 opacity-50" />
                <p className="text-sm max-w-xs">
                  {isArabic
                    ? "اختر مركز إخلاء من القائمة لرسم مسار الطريق الحقيقي على الخريطة."
                    : "Choisissez un centre d'évacuation pour tracer l'itinéraire routier réel sur la carte."}
                </p>
                {routeError && <p role="alert" className="text-xs text-amber max-w-xs">{routeError}</p>}
              </div>
            )}
          </div>

          {/* Route summary + warnings + voice (below the map) */}
          {activeRoute && !isCalculating && (
            <div className="mt-4 space-y-3">
              <div className="border-s-2 border-phosphor ps-4 py-2 flex flex-wrap gap-3 items-center justify-between">
                <div>
                  <h3 className="font-bold text-foreground flex items-center gap-2">
                    <Navigation2 className="h-4 w-4 text-foreground" />
                    {/* Fix 36 (EVAC-3): the summary heading is the outcome, not
                        the feature : on estimate it must say estimate. */}
                    {routeInfo?.source === "osrm"
                      ? isArabic
                        ? "مسار طريق حقيقي"
                        : "Itinéraire routier réel"
                      : isArabic
                        ? "مسار تقديري (خط مستقيم)"
                        : "Itinéraire estimé (à vol d'oiseau)"}
                  </h3>
                  <p className="text-xs text-muted mt-1 flex items-center gap-2">
                    <Car className="h-3 w-3" />
                    {routeInfo ? `${routeInfo.distanceKm} km / ~${routeInfo.durationMin} ${isArabic ? "دقيقة" : "min"} (${routeInfo.source === "osrm" ? "OSRM" : isArabic ? "تقدير خط مستقيم" : "estimation à vol d'oiseau"})` : "..."}
                  </p>
                  <p className="text-xs text-muted mt-1 flex items-center gap-1">
                    <Compass className="h-3 w-3" />
                    {isArabic ? "اتجاه البوصلة:" : "Cap de la boussole:"} {heading !== null ? `${heading}°` : isArabic ? "غير متاح" : "indisponible"}
                  </p>
                </div>
                <div className="text-left">
                  <Badge tone="warning" className="border-0 bg-transparent px-0 text-xs">
                    {isArabic ? "سلامة الحريق غير مُتحققة نهائيًا" : "Sécurité incendie non garantie"}
                  </Badge>
                </div>
              </div>

              {routeInfo?.source === "osrm" && routeFireProximityKm !== null && (
                routeNearFire ? (
                  <div role="alert" className="rounded-sm border border-danger bg-elevated p-3 flex items-start gap-2">
                    <Flame className="h-5 w-5 text-danger shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-danger">
                        {isArabic ? `المسار يقترب من حريق على بعد ${routeFireProximityKm.toFixed(1)} كم فقط` : `L'itinéraire passe à ${routeFireProximityKm.toFixed(1)} km d'un feu`}
                      </p>
                      <p className="text-xs text-danger mt-0.5">
                        {isArabic
                          ? "فكّر في مركز إخلاء آخر أو اتصل بالإغاثة المحلية للتأكد من الممر الآمن. اختر رقم بلدك:"
                          : "Envisagez un autre centre ou contactez les secours locaux pour confirmer le corridor sûr. Choisissez votre pays :"}
                        {emergencyContactsForLocation(userLocation).map((c) => (
                          <a key={c.phone} className="flex min-h-11 items-center underline" href={`tel:${c.phone}`}>
                            {isArabic ? `${c.countryAr} : ${c.labelAr}` : `${c.countryFr} : ${c.labelFr}`} {c.phone}
                          </a>
                        ))}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-sm border border-border bg-elevated p-3 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-foreground" />
                    <p className="text-xs text-foreground">
                      {isArabic
                        ? `أقرب نقطة حريق معروفة إلى المسار تبعد ${routeFireProximityKm.toFixed(1)} كم : لا مجاورة مباشرة ضمن ${FIRE_PROXIMITY_ALERT_KM} كم.`
                        : `Le feu connu le plus proche de l'itinéraire est à ${routeFireProximityKm.toFixed(1)} km : pas de proximité directe (< ${FIRE_PROXIMITY_ALERT_KM} km).`}
                    </p>
                  </div>
                )
              )}

              {routeError && (
                <p role="alert" className="rounded-sm border border-amber bg-elevated p-2 text-xs text-amber">{routeError}</p>
              )}

              <div className="pt-1">
                <Button
                  variant={isSpeaking ? "destructive" : "secondary"}
                  onClick={() => startVoiceNavigation(activeRoute)}
                  className={`min-h-11 min-w-11 w-full font-bold py-3 rounded-sm flex items-center justify-center gap-2 transition-colors ${
                    isSpeaking
                    ? "bg-elevated hover:bg-hover text-foreground"
                    : "border-control-border bg-panel hover:bg-hover text-foreground"
                  }`}
                >
                  <Navigation2 className="h-5 w-5" />
                  {isSpeaking
                    ? (isArabic ? "إيقاف الملاحة الصوتية" : "Arrêter la navigation")
                    : (isArabic ? "استمع إلى ملخص المسار" : "Écouter le résumé de l'itinéraire")}
                </Button>
                <p className="text-xs text-center text-muted mt-2 flex items-center justify-center gap-1">
                  <AlertTriangle className="h-3 w-3 text-amber" />
                  {isArabic ? "الصوت يلخص المسار فقط ولا يوفر ملاحة تفصيلية دون اتصال." : "Le son résume l'itinéraire uniquement; pas de navigation détaillée hors ligne."}
                </p>
              </div>
            </div>
          )}
        </div>

      </div>
    </section>
  );
}
