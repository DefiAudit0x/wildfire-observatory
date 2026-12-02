import { useEffect, useRef, useState } from "react";
import { getCartoKey, cartoUrl } from "../lib/basemap";
import L from "leaflet";
import { Report, SatelliteHotspot } from "../types";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";

function esc(str: unknown): string {
  const div = document.createElement("div");
  div.textContent = String(str ?? "");
  return div.innerHTML;
}

function safeNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

interface InteractiveMapProps {
  reports: Report[];
  satellites: SatelliteHotspot[];
  onMapClick: (lat: number, lng: number) => void;
  onConfirmReport: (id: string) => Promise<boolean>;
  selectedReportId: string | null;
  selectionVersion?: number;
  lang: "ar" | "fr";
}

export default function InteractiveMap({
  reports,
  satellites,
  onMapClick,
  onConfirmReport,
  selectedReportId,
  selectionVersion,
  lang,
}: InteractiveMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const heatRef = useRef<L.LayerGroup | null>(null);
  const markersSigRef = useRef("");
  const heatSigRef = useRef("");
  const onMapClickRef = useRef(onMapClick);
  const onConfirmReportRef = useRef(onConfirmReport);
  const basemapsRef = useRef<Record<string, L.TileLayer>>({});
  const layerControlRef = useRef<L.Control.Layers | null>(null);
  const [severityFilter, setSeverityFilter] = useState<Set<string>>(new Set(["low", "medium", "high", "critical"]));
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [heatEnabled, setHeatEnabled] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  // v2.1.1: bumped when the keyed CARTO basemap swap lands, so the layers
  // control rebuilds with the new layer references.
  const [cartoTick, setCartoTick] = useState(0);
  // Fix 35 (MAP-3): bumped when the viewport crosses the 640 px breakpoint,
  // so the layers control rebuilds with the right collapsed state — the
  // width below is otherwise sampled only when the effect runs.
  const [narrowTick, setNarrowTick] = useState(0);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  useEffect(() => {
    onConfirmReportRef.current = onConfirmReport;
  }, [onConfirmReport]);

  const isArabic = lang === "ar";

  // Initial map setup (runs once on mount)
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    // Center map around Algeria (with focus on fire-prone northern regions)
    const map = L.map(mapContainerRef.current, {
      center: [35.5, 5.0],
      zoom: 6,
      zoomControl: true,
    });

    // v2.1.0: CARTO started serving anonymous clients "API KEY REQUIRED"
    // placeholder tiles (the same watermark disaster as the native map), so
    // every basemap is now keyless: standard OSM raster for light + dark
    // (dark recolored via the .tiles-dark-filter CSS class — tiles live in
    // their own pane, markers keep their colors), OpenTopoMap for terrain.
    const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
    const tileOptions = {
      attribution: osmAttribution,
      maxZoom: 19,
    };

    const lightLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", tileOptions);
    const darkLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      ...tileOptions,
      className: "tiles-dark-filter",
    });
    const voyagerLayer = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
      ...tileOptions,
      subdomains: "abc",
      attribution: osmAttribution + ' &copy; <a href="https://www.opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    });

    // Default: light map (the dark variant is one control-click away)
    lightLayer.addTo(map);

    basemapsRef.current = { light: lightLayer, dark: darkLayer, voyager: voyagerLayer };

    // v2.1.1: if the server carries a CARTO basemap key (Render env
    // CARTO_BASEMAP_KEY → GET /api/config), swap light/dark to the keyed
    // CARTO styles and rebuild the control. Until a key is confirmed live
    // the keyless OSM layers above stay the default — the watermark era can
    // never return by default, with or without a key. Terrain (OpenTopoMap)
    // has no CARTO counterpart and stays keyless.
    let basemapSwapDisposed = false;
    getCartoKey().then((key) => {
      if (basemapSwapDisposed || !key || !mapRef.current) return;
      const current = basemapsRef.current;
      if (!current.light || !current.dark || !current.voyager) return;
      const cartoOptions = {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: "abcd" as const,
        maxZoom: 19,
      };
      const keyedLight = L.tileLayer(cartoUrl("light_all", key), cartoOptions);
      const keyedDark = L.tileLayer(cartoUrl("dark_all", key), cartoOptions);
      mapRef.current.removeLayer(current.light);
      mapRef.current.removeLayer(current.dark);
      keyedLight.addTo(mapRef.current);
      basemapsRef.current = { light: keyedLight, dark: keyedDark, voyager: current.voyager };
      setCartoTick((t) => t + 1);
    });

    // Click handler for coordinates reporting
    map.on("click", (e: L.LeafletMouseEvent) => {
      onMapClickRef.current(e.latlng.lat, e.latlng.lng);
    });

    markersRef.current = L.layerGroup().addTo(map);
    heatRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setMapReady(true);

    // Ensure correct size if container dimensions change after mount
    setTimeout(() => {
      if (mapRef.current) mapRef.current.invalidateSize();
    }, 100);

    // v1.0.4 field fix ("الخريطة لم تعد تظهر"): the one-shot 100 ms timeout
    // could not recover from a 0-size mount (fast tab switch, WebView resume,
    // late layout). Leaflet then initialized at 0×0 and never self-corrected
    // — a permanently grey container. Continuous observation keeps the canvas
    // in sync with real layout changes (same pattern CommandMap already had).
    const container = mapContainerRef.current;
    let resizeObserver: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        mapRef.current?.invalidateSize();
      });
      resizeObserver.observe(container);
    }

    return () => {
      basemapSwapDisposed = true;
      resizeObserver?.disconnect();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      markersRef.current = null;
      heatRef.current = null;
      layerControlRef.current = null;
      basemapsRef.current = {};
      markersSigRef.current = "";
      heatSigRef.current = "";
      setMapReady(false);
    };
  }, []);

  // Rebuild only the control when language changes; tile layers stay intact.
  // Fix 35 (MAP-3): matchMedia fires only on breakpoint crossing (no resize
  // storm), and re-creating the control is already the effect's job. Guarded
  // like the ResizeObserver below — jsdom has no matchMedia.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const onChange = () => setNarrowTick((t) => t + 1);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layers = basemapsRef.current;
    if (!mapReady || !map || !layers.light || !layers.voyager || !layers.dark) return;

    if (layerControlRef.current) {
      map.removeControl(layerControlRef.current);
    }

    // The expanded layers control ate the bottom-right corner on phones and
    // collided with the hint chip; collapse it below the sm breakpoint.
    // Fix 35 (MAP-3): the old condition was exactly backwards — it expanded
    // on phones and collapsed on wider screens.
    layerControlRef.current = L.control.layers(
      {
        [isArabic ? "فاتحة" : "Clair"]: layers.light,
        [isArabic ? "تضاريس" : "Terrain"]: layers.voyager,
        [isArabic ? "داكنة" : "Sombre"]: layers.dark,
      },
      undefined,
      { position: "bottomright", collapsed: window.innerWidth < 640 }
    ).addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isArabic, mapReady, cartoTick, narrowTick]);

  // Single delegated listener for all popup confirm buttons (no per-popup DOM listeners)
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const handleClick = async (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target || !target.closest) return;
      const btn = target.closest("[data-confirm-report]") as HTMLElement | null;
      if (!btn) return;
      if (btn.hasAttribute("disabled") || btn.getAttribute("aria-busy") === "true") return;
      const reportId = btn.getAttribute("data-confirm-report");
      if (!reportId) return;
      btn.setAttribute("disabled", "true");
      btn.setAttribute("aria-busy", "true");
      try {
        const confirmed = await onConfirmReportRef.current(reportId);
        if (!confirmed) {
          btn.removeAttribute("disabled");
          return;
        }
        const countEl = btn.parentElement?.querySelector("strong");
        if (countEl) {
          const currentVal = parseInt(countEl.textContent || "0", 10);
          countEl.textContent = String(currentVal + 1);
        }
        btn.className = "min-h-11 px-2 py-1 bg-panel text-muted rounded-sm text-xs cursor-not-allowed";
        btn.textContent = btn.getAttribute("data-done-text") || "✓";
      } catch {
        btn.removeAttribute("disabled");
      } finally {
        btn.removeAttribute("aria-busy");
      }
    };

    container.addEventListener("click", handleClick);
    return () => container.removeEventListener("click", handleClick);
  }, []);

  // Update markers only when the underlying data actually changed
  // (avoids clearing and rebuilding the whole map on every polling tick)
  useEffect(() => {
    const map = mapRef.current;
    const markerGroup = markersRef.current;
    if (!mapReady || !map || !markerGroup) return;

    // 2. Plot citizen reports (filtered)
    const visibleReports = reports.filter(
      (r) => severityFilter.has(r.severity) && (statusFilter === "all"
        ? r.status !== "rejected" && r.status !== "resolved"
        : r.status === statusFilter)
    );

    const getSeverityColor = (sev: string) => {
      switch (sev) {
        case "critical":
          return "#ef4444"; // red
        case "high":
          return "#ff8c1a"; // orange (== --color-orange token; literal like its siblings so the marker colour never depends on a runtime stylesheet read)
        case "medium":
          return "#f59e0b"; // amber
        default:
          return "#10b981"; // green
      }
    };

    // Heat layer toggle/refresh is tracked separately from markers
    const heatLayer = heatRef.current;
    const heatSig = `${heatEnabled ? 1 : 0}|${visibleReports.map((r) => `${r.id}:${r.lat}:${r.lng}:${r.severity}:${r.status}`).join(",")}`;
    if (heatSig !== heatSigRef.current && heatLayer) {
      heatSigRef.current = heatSig;
      heatLayer.clearLayers();
      if (heatEnabled) {
        visibleReports.forEach((rep) => {
          const weight = rep.severity === "critical" ? 0.5 : rep.severity === "high" ? 0.38 : rep.severity === "medium" ? 0.26 : 0.16;
          L.circle([rep.lat, rep.lng], {
            radius: 900,
            color: getSeverityColor(rep.severity),
            weight: 0,
            fillColor: getSeverityColor(rep.severity),
            fillOpacity: weight,
            interactive: false,
          }).addTo(heatLayer);
        });
      }
    }

    const markerSig = [
      satellites
        .map((s) => `${s.id}|${s.lat}|${s.lng}|${s.brightness}|${s.confidence}|${s.scanTime}|${s.wilaya}|${s.satellite}|${isArabic ? 1 : 0}`)
        .join(";"),
      visibleReports
        .map((r) =>
          `${r.id}|${r.lat}|${r.lng}|${r.severity}|${r.status}|${r.locationName}|${r.wilaya}|${r.timestamp}|${r.description}|${r.hasImage ? 1 : 0}|${r.reporterType || ""}|${r.consensusCount}|${r.clusterSize || 0}|${r.clusterId || ""}|${r.isClusterLeader ? 1 : 0}|${r.aiVerification?.isVerified ? 1 : 0}|${r.aiVerification?.confidence || ""}|${r.aiVerification?.aiComments || ""}|${r.aiVerification?.suggestedSeverity || ""}|${r.aiVerification?.detectedSigns?.join(",") || ""}|${isArabic ? 1 : 0}`
        )
        .join(";"),
    ].join("~");
    if (markerSig === markersSigRef.current) return;
    markersSigRef.current = markerSig;

    markerGroup.clearLayers();

    // 1. Plot NASA satellite thermal spots (MODIS/VIIRS)
    satellites.forEach((sat) => {
      // Custom pulsing red div icon
      const satelliteIcon = L.divIcon({
        className: "custom-satellite-icon",
        html: `<div class="satellite-pulse"><div class="satellite-pulse-dot"></div></div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const popupContent = `
        <div class="p-2 text-text text-sm font-sans" dir="${isArabic ? "rtl" : "ltr"}">
          <div class="flex items-center gap-2 mb-1">
            <strong class="text-danger font-bold text-base">
              ${isArabic ? "رصد حراري بالأقمار الصناعية" : "Alerte Thermique Satellite"}
            </strong>
          </div>
          <div class="space-y-1 mt-2 text-xs border-t border-border pt-2 text-text">
            <p><strong>${isArabic ? "الولاية" : "Wilaya"}:</strong> ${esc(sat.wilaya)}</p>
            <p><strong>${isArabic ? "القمر الصناعي" : "Satellite"}:</strong> NASA ${esc(sat.satellite)}</p>
            <p><strong>${isArabic ? "الإحداثيات" : "Coordonnées"}:</strong> ${safeNumber(sat.lat).toFixed(4)}, ${safeNumber(sat.lng).toFixed(4)}</p>
            <p><strong>${isArabic ? "شدة الحرارة" : "Luminosité"}:</strong> ${safeNumber(sat.brightness).toFixed(1)} K</p>
            <p><strong>${isArabic ? "نسبة التأكيد" : "Confiance"}:</strong> ${safeNumber(sat.confidence)}%</p>
            <p><strong>${isArabic ? "آخر تحديث" : "Dernière mise à jour"}:</strong> ${esc(new Date(sat.scanTime).toLocaleString(isArabic ? "ar-DZ" : "fr-FR"))}</p>
          </div>
          <p class="text-xs text-muted mt-2 italic text-center">
            ${isArabic ? "مصدر البيانات: وكالة ناسا FIRMS" : "Source : NASA FIRMS Near Real-Time"}
          </p>
        </div>
      `;

      L.marker([sat.lat, sat.lng], {
        icon: satelliteIcon,
        title: isArabic ? "رصد حراري بالأقمار الصناعية" : "Alerte Thermique Satellite",
      })
        .bindPopup(popupContent, { maxWidth: 300 })
        .addTo(markerGroup);
    });

    visibleReports.forEach((rep) => {
      const color = getSeverityColor(rep.severity);

      // Custom pulsing orange div icon with color based on severity
      const citizenIcon = L.divIcon({
        className: "custom-citizen-icon",
        html: `
          <div class="relative flex items-center justify-center pointer-events-none" style="width: 24px; height: 24px;">
            <div class="absolute rounded-full opacity-40 animate-ping pointer-events-none" style="width: 24px; height: 24px; background-color: ${color};"></div>
            <div class="shadow-lg border-2 border-white flex items-center justify-center" style="width: 14px; height: 14px; transform: rotate(45deg); background-color: ${color};">
              <span style="transform: rotate(-45deg); color: #060a07; font: 700 8px ui-monospace, monospace;">${safeNumber(rep.consensusCount)}</span>
            </div>
          </div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const aiStatusHtml = rep.aiVerification?.isVerified === true
        ? `
          <div class="mt-2 bg-panel/40 border border-phosphor/30 rounded p-1.5 text-xs text-phosphor">
            <div class="flex flex-wrap items-center gap-1 font-bold">
              <span>${isArabic ? "تحليل آلي استرشادي : يرجّح وجود حريق" : "Analyse IA indicative : incendie probable"}</span>
              <span class="bg-phosphor text-page font-mono text-xs px-1 rounded">${esc(rep.aiVerification.confidence)}%</span>
            </div>
            <p class="mt-1 text-xs text-text">${esc(rep.aiVerification.aiComments)}</p>
          </div>
        `
        : rep.aiVerification
        ? `
          <div class="mt-2 bg-panel/40 border border-amber/30 rounded p-1.5 text-xs text-amber">
            <div class="flex flex-wrap items-center gap-1 font-bold">
              <span>${isArabic ? "تحليل آلي استرشادي غير حاسم" : "Analyse IA indicative non concluante"}</span>
            </div>
            <p class="mt-1 text-xs text-text">${esc(rep.aiVerification.aiComments)}</p>
          </div>
        `
        : `
          <div class="mt-2 bg-panel border border-border rounded p-1.5 text-xs text-text text-center">
            ${isArabic ? "التحليل الآلي غير متاح أو لم يُجرَ" : "Analyse IA indisponible ou non effectuée"}
          </div>
        `;

      const getReporterBadgeHtml = (type?: string) => {
        if (rep.status === 'verified' && type === 'official') {
          return `
            <span class="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber/15 border border-amber/30 text-amber text-xs font-black">
              ${isArabic ? "الحماية المدنية" : "Protection Civile"}
            </span>
          `;
        }
        if (rep.status === 'verified' && type === 'volunteer') {
          return `
            <span class="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-phosphor/15 border border-phosphor/30 text-phosphor text-xs font-bold">
              ${isArabic ? "متطوع معتمد" : "Bénévole Météo"}
            </span>
          `;
        }
        return `
          <span class="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-panel border border-border text-muted text-xs font-medium">
            ${isArabic ? "مواطن" : "Citoyen"}
          </span>
        `;
      };

      const clusterHtml = (rep.clusterSize && rep.clusterSize > 1)
        ? `
          <div class="mt-2 bg-panel/20 border border-amber/30 rounded p-1.5 text-xs text-amber">
            <span class="font-bold">${isArabic ? "بؤرة متزامنة جغرافياً (Geo-Cluster)" : "Geo-Cluster Actif"}</span>
            <p class="text-xs text-text mt-0.5">
              ${isArabic 
                ? `تم دمج ${safeNumber(rep.clusterSize)} بلاغات متشابهة في نطاق 3 كلم للحد من التكرار.` 
                : `${safeNumber(rep.clusterSize)} rapports fusionnés dans un rayon de 3km.`}
            </p>
          </div>
        `
        : '';

      const severityBadge = `
        <span class="px-1.5 py-0.5 text-xs rounded-sm font-bold border ${rep.severity === "critical" ? "border-danger text-danger" : rep.severity === "high" ? "border-orange text-orange" : rep.severity === "medium" ? "border-amber text-amber" : "border-phosphor text-phosphor"}">
          ${isArabic ? getSeverityTextAr(rep.severity) : getSeverityTextFr(rep.severity)}
        </span>
      `;

      const popupContent = document.createElement("div");
      popupContent.dir = isArabic ? "rtl" : "ltr";
      popupContent.className = "p-2 text-text text-sm font-sans max-w-xs";
      popupContent.innerHTML = `
        <div class="flex items-start justify-between gap-2 mb-1">
          <div>
            <h3 class="font-bold text-text text-base leading-tight">${esc(rep.locationName)}</h3>
            <div class="space-y-1 mt-1">
              <span class="block text-xs text-muted font-mono">${new Date(rep.timestamp).toLocaleTimeString()}</span>
              <span class="block text-xs text-muted">${esc(rep.wilaya)}</span>
              ${getReporterBadgeHtml(rep.reporterType)}
            </div>
          </div>
          ${severityBadge}
        </div>
        <p class="text-xs text-text mt-2 bg-panel/60 p-2 rounded border border-border leading-relaxed">${esc(rep.description)}</p>
        
        ${rep.hasImage ? `<img src="/api/reports/${encodeURIComponent(rep.id)}/image" class="w-full h-24 object-cover rounded mt-2 border border-border" alt="Wildfire image" referrerPolicy="no-referrer" />` : ""}
        
        ${clusterHtml}
        ${aiStatusHtml}

        <div class="mt-3 flex flex-wrap gap-2 items-center justify-between border-t border-border pt-2">
          <span class="text-xs text-muted">
            ${isArabic ? "تأكيدات المجتمع:" : "Confirmations:"} <strong>${rep.consensusCount}</strong>
          </span>
          <button type="button" data-confirm-report="${esc(rep.id)}" data-done-text="${isArabic ? "✓ تم التأكيد" : "✓ Confirmé"}" class="min-h-11 px-2 py-1 bg-danger/10 hover:bg-danger text-danger hover:text-page rounded text-xs transition-colors font-bold cursor-pointer flex items-center gap-1  focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2">
            ${isArabic ? "تأكيد وجود حريق" : "Confirmer le feu"}
          </button>
        </div>
      `;

      // Draw cluster bounds circle if it's the leader and is part of a multi-report cluster
      if (rep.isClusterLeader && rep.clusterId && rep.clusterSize && rep.clusterSize > 1) {
        L.circle([rep.lat, rep.lng], {
          radius: 1500, // 1.5km radius for a 3km diameter cluster
          color: color,
          weight: 1.5,
          opacity: 0.8,
          dashArray: "4, 6",
          fillColor: color,
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(markerGroup);
      }

      // Attach click handler for upvote inside popup
      const marker = L.marker([rep.lat, rep.lng], { icon: citizenIcon, title: rep.locationName })
        .bindPopup(popupContent, { maxWidth: 300 })
        .addTo(markerGroup);
    });
  }, [reports, satellites, lang, isArabic, severityFilter, statusFilter, mapReady, heatEnabled]);

  // Handle flyTo when a selected report is clicked in list
  // ARC-H10 fix: this effect depended on the `reports` array identity, which is
  // replaced on every poll tick (10s/60s) — re-yanking the citizen's viewport
  // back to the selected report every 10 seconds during active incidents. The
  // effect now runs on genuine selection changes only, reading the latest
  // reports through a ref.
  const reportsForFlyRef = useRef(reports);
  useEffect(() => {
    reportsForFlyRef.current = reports;
  }, [reports]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedReportId) return;

    const report = reportsForFlyRef.current.find((r) => r.id === selectedReportId);
    if (report) {
      map.setView([report.lat, report.lng], 13, {
        animate: true,
        duration: 1.5,
      });
    }
  }, [selectedReportId, selectionVersion]);

  return (
    <Card className="relative w-full h-[300px] md:h-[450px] bg-page rounded-md overflow-hidden border border-border p-0 [&_.leaflet-popup-content-wrapper]:shadow-none! [&_.leaflet-popup-content-wrapper]:border-border! [&_.leaflet-popup-tip]:border-border!">
      <div id="map-target" ref={mapContainerRef} className="absolute inset-0" />
      
      {/* Legend overlay: on a 360dp map (328px inner) the legend's intrinsic
          width collided with the filter panel on the same top row and both
          clipped. Wrap + width cap; hide entirely on the smallest screens
          (the severity colors are repeated inside the filter chips). */}
      <div className="hidden sm:flex absolute top-3 right-3 z-[1000] max-w-[62%] bg-elevated border border-border text-xs py-2 px-3 rounded-sm flex-wrap items-center gap-3 pointer-events-none">
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 border border-danger"></span>
          <span className="text-text font-medium">
            {isArabic ? "الأقمار الصناعية (NASA)" : "Satellite (NASA)"}
          </span>
        </div>
        <div className="w-px h-3 bg-border"></div>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 border border-amber"></span>
          <span className="text-text font-medium">
            {isArabic ? "بلاغات المجتمع" : "Citoyens"}
          </span>
        </div>
      </div>

      <div className="absolute bottom-3 left-3 z-[1000] bg-elevated text-xs text-text px-2 py-1 rounded-sm border border-border pointer-events-none">
        {isArabic
          ? "انقر على أي مكان بالخريطة لتحديد موقع وإبلاغ عن حريق"
          : "Cliquez sur la carte pour épingler un feu"}
      </div>

      {/* Map Filters Toolbar: full-width strip on phones (the fixed 210px
          max-width ate ~64% of a 328px map and its chips stacked into a
          narrow column); docked panel from sm up. */}
      <Card className="absolute top-3 left-3 right-3 sm:right-auto z-[1000] bg-elevated border border-border rounded-sm p-2 space-y-1.5 sm:max-w-[280px]">
        <p id="map-filter-label" className="text-xs font-bold text-muted">
          {isArabic ? "فلاتر العرض" : "Filtres"}
        </p>
        <div className="flex items-center gap-1 flex-wrap">
          {(["critical", "high", "medium", "low"] as const).map((sev) => {
            const active = severityFilter.has(sev);
            const tones = {
              critical: "bg-danger/15 border-danger text-danger",
              high: "bg-orange/15 border-orange text-orange",
              medium: "bg-amber/15 border-amber text-amber",
              low: "bg-phosphor/15 border-phosphor text-phosphor",
            };
            return (
              <Button
                key={sev}
                variant="ghost"
                size="sm"
                onClick={() => {
                  const next = new Set(severityFilter);
                  if (next.has(sev)) {
                    next.delete(sev);
                  } else {
                    next.add(sev);
                  }
                  setSeverityFilter(next);
                }}
                aria-pressed={active}
                className={`min-h-11 px-1.5 py-0.5 rounded text-xs font-bold border transition-colors cursor-pointer ${
                  active ? tones[sev] : "text-muted border-control-border"
                }`}
              >
                {isArabic
                  ? { critical: "كارثي", high: "مرتفع", medium: "متوسط", low: "خفيف" }[sev]
                  : { critical: "Crit.", high: "Élevé", medium: "Moyen", low: "Faible" }[sev]}
              </Button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={statusFilter}
            aria-labelledby="map-filter-label"
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 min-h-11 bg-panel border border-control-border rounded-sm text-xs text-text px-2 py-1 focus:outline focus:outline-2 focus:outline-focus focus:outline-offset-2"
          >
            {(["all", "pending", "verified", "resolved", "rejected"] as const).map((st) => (
              <option key={st} value={st}>
                {st === "all"
                  ? (isArabic ? "كل الحالات" : "Tous")
                  : (isArabic ? { pending: "قيد الانتظار", verified: "مؤكد", resolved: "محلول", rejected: "مرفوض" }[st] : st)}
              </option>
            ))}
          </select>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setHeatEnabled((v) => !v)}
            aria-pressed={heatEnabled}
            className={`min-h-11 px-2 py-1 rounded text-xs font-bold border transition-colors cursor-pointer ${
              heatEnabled
                ? "bg-amber/15 text-amber border-amber"
                : "bg-panel text-muted border-control-border hover:text-text"
            }`}
          >
            {isArabic ? "حرارة" : "Chaleur"}
          </Button>
        </div>
      </Card>
    </Card>
  );
}

// Helpers for Arabic/French severity tags
function getSeverityTextAr(sev: string) {
  switch (sev) {
    case "critical":
      return "كارثي";
    case "high":
      return "مرتفع";
    case "medium":
      return "متوسط";
    default:
      return "خفيف";
  }
}

function getSeverityTextFr(sev: string) {
  switch (sev) {
    case "critical":
      return "Critique";
    case "high":
      return "Élevé";
    case "medium":
      return "Moyen";
    default:
      return "Faible";
  }
}
