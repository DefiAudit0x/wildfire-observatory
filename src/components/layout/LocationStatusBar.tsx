import { memo, useEffect, useState } from "react";
import { GeoPoint } from "../../hooks/useProximityAlerts";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

interface LocationStatusBarProps {
  isArabic: boolean;
  userLocation: GeoPoint | null;
  geoError: string | null;
  isLocating: boolean;
  isLocationStale: boolean;
  lastFixAt: number | null;
  lastFixAccuracy: number | null;
  onRequestLocation: () => void;
  locationSharingConsent: boolean;
  onToggleLocationConsent: (granted: boolean) => void;
}

/**
 * ALWAYS-VISIBLE location surface (audit): the consent toggle and the GPS
 * state previously lived inside ProximityAlertBar, which only renders while
 * alerts are active — so with an empty alert zone the user could neither
 * revoke consent (contradicting the copy "يمكنك إلغاؤها في أي وقت") nor see
 * a GPS failure. This bar is unconditional: consent stays revocable at any
 * moment and geoErrors stay surfaced even with zero active alerts.
 */
function LocationStatusBar({ isArabic, userLocation, geoError, isLocating, isLocationStale, lastFixAt, lastFixAccuracy, onRequestLocation, locationSharingConsent, onToggleLocationConsent }: LocationStatusBarProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const browserGpsState = isLocating
    ? (isArabic ? "إذن المتصفح وGPS: جارٍ تحديد الموقع" : "Navigateur et GPS : localisation en cours")
    : userLocation && !geoError
      ? `${isArabic ? "إذن المتصفح وGPS: " : "Navigateur et GPS : "}${isLocationStale ? (isArabic ? "آخر موقع معروف" : "dernière position connue") : (isArabic ? "موقع متاح" : "position disponible")} ${userLocation.lat.toFixed(3)}, ${userLocation.lng.toFixed(3)}`
      : geoError
        ? `${isArabic ? "إذن المتصفح وGPS: " : "Navigateur et GPS : "}${geoError}`
        : (isArabic ? "إذن المتصفح وGPS: بانتظار تحديد الموقع" : "Navigateur et GPS : en attente de localisation");

  return <div className="z-[1000] border-b border-border bg-elevated px-4 py-2 text-text md:px-8">
    <div className="mx-auto flex max-w-7xl flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button onClick={onRequestLocation} disabled={isLocating} size="sm" variant="secondary" className={`min-h-11 max-w-full whitespace-normal text-start rounded-control border px-3 text-sm transition-colors ${userLocation && !isLocationStale && !geoError ? "border-control-border bg-panel text-phosphor" : geoError ? "border-danger text-danger" : "border-control-border bg-panel text-amber"}`} title={geoError || (isArabic ? "إذن المتصفح وتحديد الموقع" : "Autorisation du navigateur et localisation GPS")} aria-label={browserGpsState}>{browserGpsState}</Button>
        {userLocation && lastFixAt && !geoError && <Badge variant="status" tone={isLocationStale ? "warning" : "neutral"} className={`border-0 bg-transparent p-0 text-sm ${isLocationStale ? "text-amber" : "text-muted"}`}>{isLocationStale ? (isArabic ? "إشارة GPS مفقودة" : "Signal GPS perdu") : `${isArabic ? "تحديث" : "Relevé"} ${Math.max(0, Math.round((now - lastFixAt) / 1000))}s${lastFixAccuracy !== null ? `, ±${Math.round(lastFixAccuracy)}m` : ""}`}</Badge>}
      </div>
      <Button onClick={() => onToggleLocationConsent(!locationSharingConsent)} size="sm" variant="secondary" className={`min-h-11 max-w-full whitespace-normal text-start rounded-control border px-3 text-sm transition-colors ${locationSharingConsent ? "border-control-border bg-panel text-phosphor" : "border-control-border bg-panel text-muted"}`} title={isArabic ? "مشاركة التطبيق ترسل نبض الموقع دورياً ما دام التطبيق مفتوحاً، ويمكن إيقافها من هذا الزر." : "Le partage de l'application envoie périodiquement la position tant que l'application est ouverte. Désactivez-le avec ce bouton."} aria-pressed={locationSharingConsent}>{locationSharingConsent ? (isArabic ? "موافقة مشاركة الموقع للتطبيق: ممنوحة" : "Consentement au partage dans l'application : accordé") : (isArabic ? "موافقة مشاركة الموقع للتطبيق: غير ممنوحة" : "Consentement au partage dans l'application : non accordé")}</Button>
      {locationSharingConsent && (!userLocation || isLocationStale || Boolean(geoError)) && <p role="status" className="text-xs text-amber">{isArabic ? "الموافقة محفوظة، الموقع الحالي غير متاح للمشاركة." : "Consentement enregistré, position actuelle indisponible pour le partage."}</p>}
    </div>
  </div>;
}

export default memo(LocationStatusBar);
