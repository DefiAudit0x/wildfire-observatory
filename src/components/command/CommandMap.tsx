import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { MapPin, Users } from "lucide-react";
import { Report, SatelliteHotspot, TrappedSOS } from "../../types";
import { UserLocationData } from "./StatCards";
import { MapTeamMember } from "./registeredTeams";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";

interface FocusTarget {
  lat: number;
  lng: number;
  html: string;
}

interface CommandMapProps {
  isArabic: boolean;
  satellites: SatelliteHotspot[];
  activeUsers: UserLocationData[];
  reports: Report[];
  sosCalls: TrappedSOS[];
  teamMembers: MapTeamMember[];
  focus: FocusTarget | null;
}

function esc(value: unknown): string {
  const div = document.createElement("div");
  div.textContent = String(value ?? "");
  return div.innerHTML;
}

export default function CommandMap({ isArabic, satellites, activeUsers, reports, sosCalls, teamMembers, focus }: CommandMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<L.Map | null>(null);
  const markersLayer = useRef<L.LayerGroup | null>(null);
  // W6: the 15s roster poll rebuilds every marker layer : an operator reading
  // a member's popup used to have it vanish mid-read, every 15 seconds, all
  // shift. The open popup's logical key is tracked; after each rebuild the
  // marker that owns that key re-opens its (refreshed) popup in place.
  const openPopupKeyRef = useRef<string | null>(null);
  // ARC-H9 fix: a 4s ticker used to sit in the marker effect's dependency
  // array, forcing a full teardown/rebuild of EVERY marker (and a fitBounds
  // viewport steal) every 4 seconds even with zero data changes : yanking the
  // operator's zoom/pan right after they moved it. CSS animations (animate-ping)
  // keep the live feel; the DOM no longer churns.
  const didFitRef = useRef(false);

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapRef.current || mapInstance.current) return;

    const map = L.map(mapRef.current, {
      center: [36.75, 5.0],
      zoom: 8,
      preferCanvas: true,
      zoomControl: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OSM",
    }).addTo(map);

    L.control.zoom({ position: "bottomright" }).addTo(map);
    mapInstance.current = map;
    markersLayer.current = L.layerGroup().addTo(map);

    // W6: remember WHICH popup is open (by logical key attached to the popup
    // at bind time) so the rebuild effect can re-open it.
    map.on("popupopen", (e) => {
      openPopupKeyRef.current = (e.popup as unknown as { __cmdKey?: string }).__cmdKey ?? null;
    });
    map.on("popupclose", () => {
      openPopupKeyRef.current = null;
    });

    map.invalidateSize();
    const t1 = setTimeout(() => map.invalidateSize(), 200);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    if (mapRef.current) {
      resizeObserver.observe(mapRef.current);
    }

    return () => {
      clearTimeout(t1);
      resizeObserver.disconnect();
      map.remove();
      mapInstance.current = null;
      markersLayer.current = null;
      didFitRef.current = false;
    };
  }, []);

  // Update markers when data changes
  useEffect(() => {
    if (!markersLayer.current) return;
    const layer = markersLayer.current;
    // W6: capture the open popup key BEFORE clearing (clearLayers fires
    // popupclose and would wipe the ref), then re-open the owning marker.
    const reopenKey = openPopupKeyRef.current;
    const trackPopup = (lyr: L.Layer, key: string) => {
      const popup = (lyr as unknown as { getPopup?: () => L.Popup | null }).getPopup?.();
      if (popup) (popup as unknown as { __cmdKey?: string }).__cmdKey = key;
      if (reopenKey === key && typeof (lyr as unknown as { openPopup?: () => void }).openPopup === "function") {
        (lyr as unknown as { openPopup: () => void }).openPopup();
      }
      return lyr;
    };
    layer.clearLayers();

    // Satellite hotspots as circles
    satellites.forEach((sat) => {
      L.circle([sat.lat, sat.lng], {
        radius: Math.max(sat.confidence * 100, 500),
        color: "#f97316",
        fillColor: "#f97316",
        fillOpacity: 0.25,
        weight: 1,
      }).bindPopup(`
        <div class="text-xs font-mono">
          <strong>${isArabic ? "قمر صناعي" : "Satellite"}: ${esc(sat.satellite)}</strong><br/>
          ${isArabic ? "ثقة" : "Confiance"}: ${sat.confidence}%<br/>
          ${isArabic ? "وقت المسح" : "Scan"}: ${new Date(sat.scanTime).toLocaleTimeString()}
        </div>
      `).addTo(layer);
      trackPopup(layer.getLayers().at(-1) as L.Layer, `sat:${sat.satellite}:${sat.lat},${sat.lng}`);
    });

    // User locations
    activeUsers.forEach((u) => {
      const color = u.role === "official" ? "#f59e0b" : u.role === "volunteer" ? "#10b981" : "#64748b";
      L.marker([u.lat, u.lng], {
        title: `${u.name}, ${u.role === "official" ? (isArabic ? "رسمي" : "Officiel") : u.role === "volunteer" ? (isArabic ? "متطوع" : "Bénévole") : (isArabic ? "مواطن" : "Citoyen")}`,
        icon: L.divIcon({
          className: "",
          html: `<div style="
            width:28px;height:28px;border-radius:50%;
            display:flex;align-items:center;justify-content:center;
            font-size:8px;font-weight:bold;color:var(--color-page);
            background:${color};
            border:2px solid rgba(255,255,255,0.8);
            box-shadow:0 0 15px rgba(0,0,0,0.4);
          " role="img" aria-label="${esc(u.name)}, ${u.role === "official" ? (isArabic ? "رسمي" : "Officiel") : u.role === "volunteer" ? (isArabic ? "متطوع" : "Bénévole") : (isArabic ? "مواطن" : "Citoyen")}">${u.role === "official" ? "OFF" : u.role === "volunteer" ? "VOL" : "CIT"}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      }).bindPopup(`
        <div class="text-xs font-mono space-y-1">
          <strong>${esc(u.name)}</strong><br/>
          ${isArabic ? "الدور" : "Rôle"}: ${u.role === "official" ? (isArabic ? "رسمي" : "Officiel") : u.role === "volunteer" ? (isArabic ? "متطوع" : "Bénévole") : (isArabic ? "مواطن" : "Citoyen")}<br/>
          ${isArabic ? "آخر ظهور" : "Dernière vue"}: ${new Date(u.lastSeen).toLocaleTimeString()}
        </div>
      `).addTo(layer);
      // Fix 33 (CMAP-1): popup keys identified positions, not entities : a
      // moved user lost its popup at the next rebuild (new coordinates = new
      // key), and two reports at one location shared a key so the later
      // marker's popup won. Both inputs carry stable IDs; the keys use them.
      trackPopup(layer.getLayers().at(-1) as L.Layer, `user:${u.deviceId}`);
    });

    // Reports
    reports.filter(r => r.status !== "rejected").forEach((rep) => {
      const color = rep.severity === "critical" ? "#ef4444" : rep.severity === "high" ? "var(--color-orange)" : rep.severity === "medium" ? "#eab308" : "#6ee7b7";
      L.marker([rep.lat, rep.lng], {
        icon: L.divIcon({
          className: "",
          html: `<div style="
            width:16px;height:16px;transform:rotate(45deg);
            display:flex;align-items:center;justify-content:center;
            background:${color};
            border:2px solid rgba(255,255,255,0.8);
            box-shadow:0 0 15px rgba(0,0,0,0.4);
          "><span style="transform:rotate(-45deg);font:700 8px ui-monospace,monospace;color:#060a07">${rep.consensusCount}</span></div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      }).bindPopup(`
        <div class="text-xs font-mono max-w-[200px]">
          <strong>${esc(rep.locationName)}</strong><br/>
          ${esc(rep.wilaya)}<br/>
          ${isArabic ? "الحالة" : "Statut"}: ${esc(rep.status)}<br/>
          ${esc(rep.description.substring(0, 80))}
        </div>
      `).addTo(layer);
      trackPopup(layer.getLayers().at(-1) as L.Layer, `report:${rep.id}`);
    });

    // Active SOS Calls : Fix 43 (SOS-5): a no-fix SOS has null coordinates;
    // it still appears in SosPanel, but no marker is placed (Leaflet throws
    // on null coords, and 0,0 would be a fabricated location). The type
    // predicate narrows lat/lng to number for the marker below.
    sosCalls.filter((s): s is TrappedSOS & { lat: number; lng: number } => s.status === "active" && s.lat != null && s.lng != null).forEach((sos) => {
      L.marker([sos.lat, sos.lng], {
        title: isArabic ? `استغاثة نشطة، ${sos.name}` : `SOS active, ${sos.name}`,
        icon: L.divIcon({
          className: "",
          html: `<div style="
            width:32px;height:32px;border-radius:50%;
            display:flex;align-items:center;justify-content:center;
            font-size:10px;font-weight:bold;color:var(--color-page);
            background:var(--color-danger);
            border:3px solid #ffffff;
            box-shadow:0 0 20px #ef4444;
          " role="img" aria-label="${isArabic ? "استغاثة نشطة" : "SOS active"}">SOS</div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        }),
      }).bindPopup(`
        <div class="text-xs font-mono max-w-[200px] space-y-1">
          <strong style="color:#ef4444; font-weight:900;">${isArabic ? "استغاثة نشطة" : "SOS ACTIVE"}</strong><br/>
          <strong>${esc(sos.name)}</strong><br/>
          ${isArabic ? "الهاتف" : "Tél"}: ${esc(sos.phone || (isArabic ? "غير متوفر" : "Non fourni"))}<br/>
          ${isArabic ? "الوقت" : "Temps"}: ${new Date(sos.timestamp).toLocaleTimeString()}<br/>
          <div class="pt-2">
            <a href="https://www.google.com/maps/search/?api=1&query=${sos.lat},${sos.lng}" target="_blank" style="background:#dc2626; color:#ffffff; font-weight:bold; padding:4px 8px; border-radius:4px; display:block; text-align:center; text-decoration:none;">
              ${isArabic ? "فتح في خرائط جوجل" : "Ouvrir dans Google Maps"}
            </a>
          </div>
        </div>
      `).addTo(layer);
      trackPopup(layer.getLayers().at(-1) as L.Layer, `sos:${sos.id}`);
    });

    // Team Mode (Phase 1): REAL field-team member positions from the live
    // registry (GET /api/teams) : breadcrumb trail, accuracy circle, and a
    // labelled marker per member. v2.3.0 removed the simulated team markers
    // that used to animate fictional units toward SOS calls.
    teamMembers.forEach((m) => {
      const color = m.teamType === "protection_civile" ? "#ef4444" : "#10b981";
      if (m.trail.length >= 2) {
        L.polyline(m.trail.map((p) => [p.lat, p.lng] as [number, number]), {
          color,
          weight: 2,
          opacity: 0.55,
          dashArray: "4 6",
        }).addTo(layer);
      }
      if (m.online && m.accuracy !== null && m.accuracy > 0) {
        L.circle([m.lat, m.lng], {
          radius: m.accuracy,
          color,
          weight: 1,
          opacity: 0.35,
          fillOpacity: 0.06,
        }).addTo(layer);
      }
      L.marker([m.lat, m.lng], {
        icon: L.divIcon({
          className: "",
          html: `
            <div style="position:relative; width:120px;">
              <div style="
                width:26px;height:26px;border-radius:8px;
                display:flex;align-items:center;justify-content:center;
                font-size:12px;font-weight:900;color:#000;
                background:${color};
                border:2px solid rgba(255,255,255,0.85);
                box-shadow:0 0 14px rgba(0,0,0,0.5);
                ${m.online ? "" : "opacity:0.45;"}
              ">⌖</div>
              <div style="
                position:absolute;top:-16px;left:50%;transform:translateX(-50%);
                white-space:nowrap;font-size:9px;font-weight:700;
                background:rgba(9,9,11,0.85);color:#e4e4e7;
                padding:1px 5px;border-radius:4px;border:1px solid rgba(255,255,255,0.12);
                max-width:118px;overflow:hidden;text-overflow:ellipsis;
              ">${esc(m.name)}</div>
            </div>
          `,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      }).bindPopup(`
        <div class="text-xs font-mono p-1 space-y-1" dir="${isArabic ? "rtl" : "ltr"}">
          <strong style="color:${color};">⌖ ${esc(m.name)}</strong><br/>
          <span class="text-text">${esc(m.teamName)}</span><br/>
          ${isArabic ? "الحالة" : "Statut"}: ${m.online ? (isArabic ? "متصل" : "En ligne") : isArabic ? "غير متصل" : "Hors ligne"}<br/>
          ${m.speed !== null ? `${isArabic ? "السرعة" : "Vitesse"}: ${(m.speed * 3.6).toFixed(0)} km/h<br/>` : ""}
          ${m.batteryPct !== null ? `${isArabic ? "البطارية" : "Batterie"}: ${Math.round(m.batteryPct)}%<br/>` : ""}
          ${m.lastSeen ? `${isArabic ? "آخر نبضة" : "Dernier ping"}: ${new Date(m.lastSeen).toLocaleTimeString()}<br/>` : ""}
          <span class="text-text">GPS: ${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}</span>
        </div>
      `).addTo(layer);
      trackPopup(layer.getLayers().at(-1) as L.Layer, `member:${m.memberId}`);
    });

    // ARC-H9 fix: fitBounds only ONCE on first data arrival : the operator
    // keeps full control of the viewport afterwards (use the focus prop to
    // deliberately move the camera).
    if (!didFitRef.current && activeUsers.length > 0 && mapInstance.current) {
      const group = L.featureGroup(activeUsers.map((u) => L.marker([u.lat, u.lng])));
      mapInstance.current.fitBounds(group.getBounds().pad(0.2));
      didFitRef.current = true;
    }
  }, [activeUsers, satellites, reports, sosCalls, isArabic, teamMembers]);

  // External focus target (e.g. from table "تحديد" buttons)
  useEffect(() => {
    if (focus && mapInstance.current) {
      mapInstance.current.setView([focus.lat, focus.lng], 13);
      L.popup()
        .setLatLng([focus.lat, focus.lng])
        .setContent(focus.html)
        .openOn(mapInstance.current);
    }
  }, [focus]);

  return (
    <Card variant="elevated" className="lg:col-span-8 overflow-hidden p-0  [&_.leaflet-control-attribution]:!bg-page [&_.leaflet-control-attribution]:!text-muted [&_.leaflet-control-attribution_a]:!text-info">
      <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
        <div className="flex items-center gap-2">
          <MapPin className="size-4 text-warning" aria-hidden="true" />
          <h2 className="text-label font-bold text-foreground">
            {isArabic ? "خريطة القيادة : جميع النقاط" : "Carte de commandement : tous les points"}
          </h2>
        </div>
        <Badge variant="coverage" tone="info" className="text-xs">
          <Users className="size-3" aria-hidden="true" />
          {activeUsers.length} {isArabic ? "مستخدم" : "utilisateurs"}
        </Badge>
      </div>
      <div ref={mapRef} className="h-[400px] md:h-[500px] w-full" />
    </Card>
  );
}
