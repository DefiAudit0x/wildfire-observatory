import { memo } from "react";
import { ProximityAlert } from "../../hooks/useProximityAlerts";
import { Card } from "../ui/Card";
import { AlertTriangle, MapPin, Volume2, VolumeX } from "lucide-react";
import { Button } from "../ui/Button";

interface ProximityAlertBarProps {
  isArabic: boolean;
  activeAlerts: ProximityAlert[];
  isMuted: boolean;
  onToggleMute: () => void;
  /** Highlights the nearest active alert on the map. */
  onShowThreat: () => void;
}

function ProximityAlertBar({
  isArabic,
  activeAlerts,
  isMuted,
  onToggleMute,
  onShowThreat,
}: ProximityAlertBarProps) {
  return (
    <div className="z-[1001] border-b border-danger bg-panel px-4 py-3 text-text md:px-8">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 lg:flex-row lg:items-center">
        {/* Left/Right core threat status */}
        <div className="flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-danger" aria-hidden="true" />

          <Card
            variant="status"
            role="alert"
            aria-live="assertive"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm"
          >
            <p className="flex items-center gap-1 text-sm font-bold text-danger">
              {isArabic ? "تنبيه: بؤر خطر قريبة من موقعك" : "Alerte : foyers à proximité de votre position"}
            </p>
            <p className="mt-1 text-sm leading-normal text-text">
              {isArabic
                ? `رصد ${activeAlerts.length} بؤرة ضمن النطاق التحذيري (${activeAlerts[0].thresholdKm.toFixed(1)} كم - حسب الخطورة). الأقرب: "${activeAlerts[0].locationName}" على بعد ${activeAlerts[0].distance.toFixed(1)} كم.`
                : `${activeAlerts.length} foyer(s) dans le rayon d'alerte (${activeAlerts[0].thresholdKm.toFixed(1)} km - selon la sévérité). Le plus proche : "${activeAlerts[0].locationName}" à ${activeAlerts[0].distance.toFixed(1)} km.`
              }
            </p>
            {/* Threat semantics (audit): the siren fires on CONFIRMED citizen
                reports only. Satellite hotspots (thermal points, unconfirmed)
                never trigger an alarm - a false siren costs more than a missed
                hotspot. The nearest hotspot is still shown on the map. */}
            <p className="mt-1 text-sm leading-normal text-muted">
              {isArabic
                ? "التنبيهات مبنية على بلاغات المواطنين الموثقة فقط - بقع الأقمار الصناعية الحرارية غير المؤكدة لا تُطلق إنذاراً."
                : "Alarme basée sur les signalements citoyens vérifiés uniquement - les points thermiques satellites (non confirmés) ne déclenchent pas d'alerte."}
            </p>
          </Card>
        </div>

        {/* Controls - the GPS status and location-sharing consent live in the
            always-visible LocationStatusBar, NOT here: this bar only renders
            while alerts are active, so it must never be the only home of a
            control that must stay reachable (consent revocation) or an error
            that must stay visible (GPS failure). */}
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <Button
            onClick={onToggleMute}
            aria-pressed={isMuted}
            size="sm"
            variant="secondary"
            className="min-h-11 rounded-control border-border bg-elevated px-3 text-sm text-text hover:bg-hover"
          >
            {isMuted ? <><Volume2 className="h-4 w-4" />{isArabic ? "تشغيل الصوت" : "Activer le son"}</> : <><VolumeX className="h-4 w-4" />{isArabic ? "كتم صوت الصفارة" : "Couper la sirène"}</>}
          </Button>

          <Button
            onClick={onShowThreat}
            size="sm"
            variant="primary"
            className="min-h-11 rounded-control px-3 text-sm"
          >
            <><MapPin className="h-4 w-4" />{isArabic ? "عرض الخطر على الخريطة" : "Voir la menace sur la carte"}</>
          </Button>
        </div>
      </div>
    </div>
  );
}

export default memo(ProximityAlertBar);
