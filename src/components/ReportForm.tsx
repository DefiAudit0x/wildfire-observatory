import { useRef, useState } from "react";
import { Camera, MapPin, Loader2, Upload, AlertTriangle, CheckCircle, Check } from "lucide-react";
import { useReportFields } from "../hooks/reportForm/useReportFields";
import { useReportCamera } from "../hooks/reportForm/useReportCamera";
import { useReportImage } from "../hooks/reportForm/useReportImage";
import { useOfflineDraftQueue } from "../hooks/reportForm/useOfflineDraftQueue";
import { useReportSubmit } from "../hooks/reportForm/useReportSubmit";
import { captureStampedFrame } from "../hooks/reportForm/stampCapture";
import { getBearingDirection } from "../hooks/reportForm/reportFormShared";
import type { SyncState } from "../utils/datasetHealth";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Dialog, DialogTitle } from "./ui/Dialog";
import { Input } from "./ui/Input";
import { Select } from "./ui/Select";
import { Textarea } from "./ui/Textarea";

/**
 * ARC-H13 — ReportForm is now a THIN ORCHESTRATOR. The former 1905-line
 * god-component fused ~9 concerns; the logic lives in one-owner-per-slice
 * hooks under src/hooks/reportForm/ while this file keeps the EXACT public
 * surface (props + the three exported contract helpers) and the same event handlers:
 *
 *   reportFormShared      — types + pure contract helpers (re-exported below)
 *   stampCapture          — pure canvas capture + telemetry HUD stamp
 *   useReportFields       — fields, wilaya geofence, reverse geo, GPS
 *   useReportCamera       — camera lifecycle, compass, correlation (ARC-H12/M20)
 *   useReportImage        — attach/compress + edge-AI pre-scan
 *   useOfflineDraftQueue  — durable drafts queue + connectivity sync (ARC-L10/L15)
 *   useReportSubmit       — validation, idempotency, offline intercept, badge
 *
 * Shared spinner/feedback: isSubmitting and errorMsg are single states owned
 * HERE (set by the fields/GPS, camera, image and submit paths through their
 * injected setters) — exactly the original single-state topology.
 */

// Public contract surface (pinned by tests/report-form-contract.test.ts) —
// the implementations moved verbatim into reportFormShared.ts.
export { toUserFacingSubmitError, isResolvedWilayaMismatch, normalizeSubmissionResult } from "../hooks/reportForm/reportFormShared";

interface ReportFormProps {
  mapClickedCoords: { lat: number; lng: number } | null;
  onSubmit: (data: any) => Promise<any>;
  lang: "ar" | "fr";
  reports?: any[];
  /** Live wilaya list from the observatory API (single source of truth).
      Falls back to the static list below until the API responds. */
  wilayas?: { nameAr: string; nameFr: string }[];
  syncState?: SyncState;
}

export default function ReportForm({ mapClickedCoords, onSubmit, lang, reports = [], wilayas, syncState = "never" }: ReportFormProps) {
  const isArabic = lang === "ar";
  // Single spinner + single feedback line, shared by GPS/camera/image/submit
  // and the offline sync loop — the original component's exact topology.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fields = useReportFields({ mapClickedCoords, wilayas, isArabic, setErrorMsg });
  const camera = useReportCamera({ lat: fields.lat, lng: fields.lng, reports, isArabic, setErrorMsg });
  const imageState = useReportImage({ isArabic, setErrorMsg });
  const queue = useOfflineDraftQueue({ onSubmit, isArabic, setSubmitting: setIsSubmitting });
  const submit = useReportSubmit({
    onSubmit,
    isArabic,
    fields: { values: fields.values, resetForNextReport: fields.resetForNextReport },
    image: { image: imageState.image, compressedSize: imageState.compressedSize, resetImage: imageState.resetImage },
    camera: { resetOrientation: camera.resetOrientation },
    drafts: {
      isOffline: queue.isOffline,
      isOfflineSimulation: queue.isOfflineSimulation,
      persistDraft: queue.persistDraft,
    },
    setSubmitting: setIsSubmitting,
    setErrorMsg,
  });

  const {
    lat, setLat, lng, setLng, locationName, setLocationName, wilaya, setWilaya,
    severity, setSeverity, description, setDescription,
    reporterName, setReporterName, reporterPhone, setReporterPhone,
    reporterType, setReporterType, reporterBadgeCode, setReporterBadgeCode,
    isLocating, wilayaOptions, wilayaNote, setWilayaNote, handleGetLocation,
  } = fields;
  const {
    isCameraOpen, cameraStatus, stream, videoRef, heading, pitch,
    headingSource, pitchSource, matchedReport, alignmentAccuracy,
    showCalibrationGuide, setShowCalibrationGuide, includeTelemetry, setIncludeTelemetry,
    safeAlignmentAccuracy, safeMatchedDistance, safeMatchedBearing,
    startCamera, stopCamera, setManualHeading, setManualPitch,
  } = camera;
  const {
    image, originalSize, compressedSize, isCompressing, uploadWarning, edgeAiStatus,
    handleImageChange, applyCapturedImage, runEdgeAiPreScan,
  } = imageState;
  const {
    isOffline, isOfflineSimulation, allowOfflineSimulation, offlineDrafts,
    syncStatusMsg, toggleOfflineSimulation, syncOfflineDrafts,
  } = queue;
  const { successReport, dismissSuccess, handleSubmit } = submit;

  // High-fidelity image capture with embedded watermarked telemetry — the
  // canvas work itself is the pure stampCapture module; this composition
  // wires the hook states in and applies the result (ported verbatim).
  const captureSnapshot = () => {
    const stamp = captureStampedFrame({
      stream,
      video: videoRef.current,
      lat,
      lng,
      heading,
      pitch,
      headingSource,
      pitchSource,
      includeTelemetry,
      matchedReport,
      alignmentAccuracy,
      isArabic,
      bearingDirection: (angle: number) => getBearingDirection(angle, isArabic),
    });
    if (!stamp.ok) {
      setErrorMsg(isArabic ? stamp.errorAr : stamp.errorFr);
      stopCamera();
      return;
    }
    applyCapturedImage(stamp.dataUrl);
    // Note: telemetry overlay avoids raw image degradation while keeping a
    // high-fidelity snapshot for the Gemini vision verification.
    runEdgeAiPreScan(stamp.dataUrl);
    stopCamera();
  };

  return (
    <section className="min-w-0 bg-page text-foreground" dir={isArabic ? "rtl" : "ltr"}>
      <div className="flex items-center gap-2 mb-4">
        <div className="text-danger">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="font-bold text-base text-foreground">
          {isArabic ? "إرسال بلاغ عاجل عن حريق" : "Signaler d'urgence un incendie"}
        </h2>
      </div>

      {/* --- OFFLINE / ONLINE STATUS SELECTOR & DRAFTS SYNC QUEUE --- */}
      <section className="mb-4 flex min-w-0 flex-col gap-2 border-s-2 border-control-border ps-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span role="status" className={isOffline || isOfflineSimulation ? "text-xs text-amber" : "text-xs text-muted"}>
              {isOfflineSimulation
                ? (isArabic ? "محاكاة انقطاع الشبكة : تُحفظ المسودات محليًا" : "Simulation hors-ligne : brouillons enregistrés localement")
                : isOffline
                  ? (isArabic ? "الاتصال غير متاح : تُحفظ المسودات محليًا" : "Connexion indisponible : brouillons enregistrés localement")
                  : syncState === "live"
                    ? (isArabic ? "الخادم متاح : البلاغات تُرسل مباشرة" : "Serveur disponible : envoi direct")
                    : syncState === "partial" || syncState === "degraded" || syncState === "stale"
                      ? (isArabic ? "الخادم متاح جزئيًا : تحقق من حالة المزامنة" : "Serveur partiellement disponible : vérifiez la synchronisation")
                      : (isArabic ? "لم تُؤكّد جاهزية الخادم : ستظهر النتيجة بعد الإرسال" : "La disponibilité du serveur n'est pas confirmée : le résultat apparaîtra après l'envoi")}
            </span>
          </div>

          {allowOfflineSimulation && (
            <Button
              variant="secondary"
              size="md"
              type="button"
              onClick={toggleOfflineSimulation}
              className={`px-2 py-1 rounded text-xs font-bold border transition-colors cursor-pointer ${
                isOfflineSimulation
                  ? "bg-elevated text-amber border-amber hover:bg-elevated"
                  : "bg-panel text-muted border-control-border hover:bg-hover"
              }`}
            >
              {isOfflineSimulation
                ? (isArabic ? "إيقاف المحاكاة" : "Désactiver la simulation")
                : (isArabic ? "محاكاة Offline (تطوير)" : "Simuler le hors-ligne (dev)")}
            </Button>
          )}
        </div>

        {offlineDrafts.length > 0 && (
          <section className="space-y-2 border-s-2 border-amber ps-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-amber">
                {isArabic ? `لديك ${offlineDrafts.length} مسودة بانتظار المزامنة` : `${offlineDrafts.length} brouillon(s) en attente de synchronisation`}
              </span>
              {!isOffline && !isOfflineSimulation && (
                <Button
                  variant="secondary"
                  size="md"
                  type="button"
                  onClick={syncOfflineDrafts}
                  disabled={isSubmitting}
                  className="px-2.5 py-1 bg-elevated hover:bg-hover text-amber rounded border border-amber text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <span>{isArabic ? "مزامنة وبث المسودات" : "Mynchroniser les brouillons"}</span>
                  )}
                </Button>
              )}
            </div>
          </section>
        )}
        {syncStatusMsg && (
          <p role="status" aria-live="polite" className="text-xs text-foreground leading-relaxed">{syncStatusMsg}</p>
        )}
        {offlineDrafts.filter((draft) => draft.lastError).map((draft) => (
          <p key={draft.id} role="alert" className="border-s-2 border-amber ps-3 text-xs text-amber break-words">{draft.lastError}</p>
        ))}
      </section>

      {successReport ? (
        <section className="space-y-4 border-s-2 border-control-border ps-4">
          <div className="inline-flex text-phosphor">
            <CheckCircle className="h-10 w-10" />
          </div>
          <h3 className="font-bold text-lg text-phosphor">
            {successReport.isOfflineDraft
              ? (isArabic ? "تم حفظ البلاغ كمسودة" : "Signalement enregistré comme brouillon")
              : successReport.responseValid === false
                ? (isArabic ? "تم قبول البلاغ : جارٍ مزامنته" : "Signalement accepté : synchronisation en cours")
                : (isArabic ? "تم إرسال البلاغ بنجاح" : "Signalement envoyé avec succès !")}
          </h3>
          <p className="text-xs text-foreground leading-relaxed max-w-sm mx-auto">
            {successReport.isOfflineDraft
              ? (isArabic
                  ? "حُفظ البلاغ كمسودة على جهازك. ستتم محاولة مزامنته عند عودة الاتصال، والتحقق بالذكاء الاصطناعي يتم بعد وصوله إلى الخادم."
                  : "Signalement enregistré sur votre appareil. Une synchronisation sera tentée au retour du réseau ; l'analyse IA se fait côté serveur.")
              : successReport.responseValid === false
                ? (isArabic
                    ? "قبل الخادم طلب البلاغ، لكن استجابته التفصيلية لم تكن صالحة للعرض. ستتم إعادة المزامنة قبل عرض الحالة النهائية، دون اختلاق حالة أو نتيجة."
                    : "Le serveur a accepté le signalement, mais sa réponse détaillée n'était pas exploitable. Une resynchronisation est lancée avant d'afficher l'état final.")
                : (isArabic
                    ? "شكراً لك. تم قبول البلاغ، وقد تظهر نتيجة التحليل أو المراجعة لاحقًا. لا يعني قبول الإرسال أن البلاغ حقيقة موثقة تلقائيًا."
                    : "Merci. Le signalement est accepté ; l'analyse ou la revue peuvent intervenir ensuite. L'acceptation de l'envoi ne constitue pas une confirmation du fait.")}
          </p>

          {/* Honest disclosure when the photo could not be transmitted (bad
              data URL, decoder failure): the report WAS accepted, but without
              the evidence photo — a silent drop would mislead the reporter
              into believing the image reached the coordination team. */}
          {successReport.imageNotAttached && (
            <div className="border-s-2 border-amber ps-3 text-start" dir={isArabic ? "rtl" : "ltr"}>
              <p className="text-xs text-amber font-bold mb-1">
                {isArabic ? "أُرسل البلاغ بدون الصورة" : "Signalement envoyé SANS photo"}
              </p>
              <p className="text-xs text-foreground leading-relaxed">
                {isArabic
                  ? "تعذّر إرسال الصورة (ملف تالف أو غير قابل للقراءة). البلاغ وصل، لكن الصورة لن تصل إلى فريق التنسيق : حاول إعادة الإرسال بصورة أخرى."
                  : "La photo n'a pas pu être transmise (fichier illisible). Le signalement est bien arrivé, mais l'équipe ne recevra pas l'image : réessayez avec une autre photo."}
              </p>
            </div>
          )}

          {/* AI Feedback presentation */}
          {successReport.aiVerification && (
            <div className="border-s-2 border-control-border ps-3 text-start" dir={isArabic ? "rtl" : "ltr"}>
              <div className="flex items-center gap-1 text-muted font-bold text-xs mb-1.5 justify-between">
                <span>{isArabic ? "تحليل بصري مساعد بالذكاء الاصطناعي (Gemini)" : "Analyse visuelle assistée par IA (Gemini)"}</span>
                <span className="bg-panel border border-control-border text-muted px-1.5 py-0.5 rounded text-xs">
                  {Number.isFinite(Number(successReport.aiVerification.confidence))
                    ? `${Math.max(0, Math.min(100, Number(successReport.aiVerification.confidence)))}% ${isArabic ? "مؤشر تحليل" : "indice d'analyse"}`
                    : (isArabic ? "غير متاح" : "indisponible")}
                </span>
              </div>
              <p className="text-xs text-foreground mb-2 leading-relaxed">
                {successReport.aiVerification.aiComments}
              </p>
              <div className="flex flex-wrap gap-1">
                {(Array.isArray(successReport.aiVerification.detectedSigns) ? successReport.aiVerification.detectedSigns : []).map((sign: string, idx: number) => (
                  <span key={`${sign}-${idx}`} className="bg-panel text-foreground text-xs px-2 py-0.5 rounded border border-border">
                    {sign}
                  </span>
                ))}
              </div>
            </div>
          )}

          <Button
            variant="secondary"
            className="w-full py-2.5"
            onClick={dismissSuccess}
          >
            {isArabic ? "تقديم بلاغ آخر" : "Faire un autre signalement"}
          </Button>
        </section>
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">

          {/* Coordinates Grid */}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
            <div>
              <div className="relative">
                <Input
                  label={isArabic ? "خط العرض (Latitude)" : "Latitude"}
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}

                  className="w-full bg-panel py-2 pl-3 pr-8 text-sm text-foreground"
                  wrapperClassName="gap-1 text-xs"
                  required
                  id="report-lat" />
                <MapPin aria-hidden="true" className="absolute right-2.5 top-[2.4rem] h-3.5 w-3.5 text-muted" />
              </div>
            </div>
            <div>
              <div className="relative">
                <Input
                  label={isArabic ? "خط الطول (Longitude)" : "Longitude"}
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}

                  className="w-full bg-panel py-2 pl-3 pr-8 text-sm text-foreground"
                  wrapperClassName="gap-1 text-xs"
                  required
                  id="report-lng" />
                <MapPin aria-hidden="true" className="absolute right-2.5 top-[2.4rem] h-3.5 w-3.5 text-muted" />
              </div>
            </div>
          </div>

          {/* Smart Location Button & Instructions */}
          <div className="flex flex-col gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={handleGetLocation}
              disabled={isLocating}
              className="w-full py-2 bg-elevated border-control-border text-foreground text-xs font-semibold"
            >
              {isLocating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{isArabic ? "جاري جلب موقعك بالـ GPS..." : "Acquisition GPS..."}</span>
                </>
              ) : (
                <>
                  <MapPin className="h-3.5 w-3.5 text-muted" />
                  <span>{isArabic ? "تحديد موقعي التلقائي (الـ GPS)" : "Me géolocaliser automatiquement"}</span>
                </>
              )}
            </Button>
            <p className="text-xs text-muted leading-relaxed">
              {isArabic
                ? "تلميح: يمكنك أيضاً تحديد الموقع بدقة تامة بمجرد النقر فوق أي نقطة على الخريطة مباشرة!"
                : "Astuce : vous pouvez aussi cliquer directement sur la carte pour épingler le feu"}
            </p>
          </div>

          {/* Location Name & Wilaya */}
          <div className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
            <div>
              <Select
                label={isArabic ? "الولاية" : "Wilaya"}
                value={wilaya}
                onChange={(e) => {
                  setWilaya(e.target.value);
                  setWilayaNote(null);
                }}
                className="w-full bg-panel py-2 px-3 text-sm text-foreground cursor-pointer"
                wrapperClassName="gap-1 text-xs"
                required
                id="report-wilaya">
                <option value="">{isArabic ? "-- اختر الولاية --" : "-- Choisir Wilaya --"}</option>
                {wilayaOptions.map((w) => (
                  <option key={`${w.nameAr}-${w.nameFr}`} value={`${w.nameAr} (${w.nameFr})`}>
                    {isArabic ? w.nameAr : w.nameFr}
                  </option>
                ))}
              </Select>
              {wilayaNote && (
                <div className={`mt-1.5 p-2 rounded-control border text-xs leading-relaxed ${
                  wilayaNote.kind === "suggest"
                    ? "bg-elevated border-control-border text-muted"
                    : "bg-elevated border-amber text-amber"
                }`}>
                  <div className="flex items-start justify-between gap-2">
                    <span>{isArabic ? wilayaNote.textAr : wilayaNote.textFr}</span>
                    {wilayaNote.kind === "suggest" && wilayaNote.option && (
                      <button
                        type="button"
                        onClick={() => {
                          setWilaya(wilayaNote.option!);
                          setWilayaNote(null);
                        }}
                        className="min-h-11 min-w-11 shrink-0 px-2 py-1 bg-panel border border-control-border text-muted rounded text-xs font-semibold cursor-pointer hover:bg-elevated"
                      >
                        {isArabic ? "استخدام" : "Utiliser"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div>
              <Input
                label={isArabic ? "اسم التجمع السكني أو الغابة (اختياري)" : "Nom du lieu / Forêt (optionnel)"}
                type="text"
                value={locationName}
                maxLength={200}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder={isArabic ? "مثال: غابة جبل الوحش، بالقرب من السد" : "Ex: Forêt de Seraïdi, près du réservoir"}
                className="w-full bg-panel py-2 px-3 text-xs text-foreground"
                wrapperClassName="gap-1 text-xs"
                id="report-location-name" />
            </div>
          </div>

          {/* Severity & Contact */}
          <fieldset>
            <legend className="mb-1.5 block text-xs font-bold text-muted">
              {isArabic ? "مستوى خطورة النيران ومداها" : "Intensité et gravité"}
            </legend>
            <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] gap-2">
              {[
                { val: "low", labelAr: "خفيف", labelFr: "Faible" },
                { val: "medium", labelAr: "متوسط", labelFr: "Moyen" },
                { val: "high", labelAr: "مرتفع", labelFr: "Élevé" },
                { val: "critical", labelAr: "كارثي", labelFr: "Critique" },
              ].map((item) => (
                <Button
                  key={item.val}
                  variant="secondary"
                  size="md"
                  type="button"
                  onClick={() => setSeverity(item.val)}
                  aria-pressed={severity === item.val}
                  className={`py-2 px-1 text-center rounded-control border text-xs font-bold cursor-pointer transition-colors ${
                    severity === item.val
                      ? "bg-active text-foreground border-amber "
                      : "bg-panel text-foreground border-control-border hover:bg-hover"
                  }`}
                >
                  {isArabic ? item.labelAr : item.labelFr}
                </Button>
              ))}
            </div>
          </fieldset>

          {/* Description */}
          <div>
            <Textarea
              label={isArabic ? "الوصف التفصيلي وحالة النيران" : "Description et détails du feu"}
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isArabic
                  ? "ما الذي يحترق؟ هل النيران تقترب من المنازل والقرى؟ هل تتوفر سيارات الإطفاء؟..."
                  : "Qu'est-ce qui brûle ? Le feu approche-t-il des habitations ? Quel est l'état du vent ?..."
              }
              rows={3}
              className="w-full bg-panel p-3 text-sm text-foreground leading-relaxed"
              wrapperClassName="gap-1 text-xs"
              required
              id="report-description" />
          </div>

          {/* Image upload with bandwidth simulation compression info */}
          <div>
            <label htmlFor="report-image-file" className="mb-1 block text-xs font-bold text-muted">
              {isArabic ? "التقاط أو إرفاق صورة ميدانية (تُضغط تلقائياً)" : "Prendre / Joindre une photo (compressée auto)"}
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                tabIndex={-1}
                accept="image/*"
                ref={fileInputRef}
                onChange={handleImageChange}
                className="sr-only"
                id="report-image-file"
              />
              <Button
                variant="secondary"
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isCompressing}
                className="py-2.5 px-4 bg-panel border-border text-foreground text-xs font-medium"
              >
                {isCompressing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-muted" />
                    <span>{isArabic ? "جاري ضغط الصورة..." : "Compression de la photo..."}</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4 text-muted" />
                    <span>{isArabic ? "إرفاق ملف صورة" : "Joindre un fichier"}</span>
                  </>
                )}
              </Button>

              <Button
                variant="secondary"
                type="button"
                onClick={startCamera}
                className="py-2.5 px-4 border-control-border bg-panel text-foreground text-xs font-semibold hover:bg-hover"
              >
                <Camera className="h-4 w-4" />
                <span>{isArabic ? "كاميرا ميدانية وبوصلة" : "Caméra & Boussole"}</span>
              </Button>

              <label className="flex min-h-11 items-center gap-2 text-xs text-muted cursor-pointer select-none">
                <span className="relative flex size-11 shrink-0 items-center justify-center">
                  <input
                    type="checkbox"
                    checked={includeTelemetry}
                    onChange={(e) => setIncludeTelemetry(e.target.checked)}
                    className="peer absolute inset-0 size-11 appearance-none rounded-control border border-control-border bg-panel checked:bg-active"
                  />
                  <Check aria-hidden="true" className="pointer-events-none relative h-5 w-5 text-foreground opacity-0 peer-checked:opacity-100" />
                </span>
                <span>{isArabic ? "إضافة ختم الاتجاه والارتفاع على الصورة" : "Imprimer cap & inclinaison sur la photo"}</span>
              </label>

              {image && (
                <div className="flex flex-col gap-2">
                  <section className="flex items-center gap-2 border-s-2 border-control-border ps-3">
                    <img src={image} className="h-8 w-12 rounded border border-border object-cover" alt={isArabic ? "التقاط أو إرفاق صورة ميدانية (تُضغط تلقائياً)" : "Prendre / Joindre une photo (compressée auto)"} />
                    <div className="text-xs text-muted leading-none">
                      <span className="text-xs text-muted">{isArabic ? "مضغوطة بنجاح" : "Compressé"}</span>
                      <p className="mt-0.5">{compressedSize} <span className="line-through text-xs text-muted">({originalSize})</span></p>
                    </div>
                  </section>

                  {uploadWarning && (
                    <div className="p-2.5 rounded-control border border-amber bg-elevated text-amber text-xs leading-relaxed">
                      {uploadWarning}
                    </div>
                  )}

                  {edgeAiStatus && (
                    <div className={`p-2.5 rounded-control border text-xs flex items-start gap-2 leading-relaxed ${
                      edgeAiStatus.success
                        ? "bg-elevated border-control-border text-muted"
                        : "bg-elevated border-amber text-amber"
                    }`}>

                      <div className="flex-1">
                        <div className="flex items-center justify-between font-semibold mb-0.5">
                          <span>{isArabic ? "فحص بصري أولي (محلي في المتصفح):" : "Pré-scan visuel local :"}</span>
                          <span className={`px-1 rounded text-xs font-semibold ${
                            edgeAiStatus.success ? "bg-elevated text-muted" : "bg-elevated text-amber"
                          }`}>
                            {edgeAiStatus.confidence}% {isArabic ? "مؤشر لوني" : "score visuel"}
                          </span>
                        </div>
                        <p>{isArabic ? edgeAiStatus.messageAr : edgeAiStatus.messageFr}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <details className="mt-2 text-xs text-muted">
              <summary className="min-h-11 cursor-pointer list-inside rounded-control border-s-2 border-control-border ps-3 py-3">
                {isArabic ? "تُضغط الصور محلياً." : "Les images sont compressées localement."}
              </summary>
              <p className="pt-2 leading-relaxed">
                {isArabic
                  ? "قد تتضمن الصور الملتقطة بالكاميرا ختم الموقع والوقت؛ الصور المرفوعة لا تُعامل كإثبات GPS/وقت. المطابقة مع البلاغات المجاورة تقديرية ولا تُثبت الحريق."
                  : "Les captures caméra peuvent porter une empreinte de position et d'heure ; les fichiers joints ne constituent pas une preuve GPS/temps. L'alignement reste une estimation."}
              </p>
            </details>
          </div>

      {/* Camera: shared Dialog owns overlay, focus trap and scroll boundary. */}
      {isCameraOpen && (
        <Dialog open={isCameraOpen} onOpenChange={(open) => { if (!open) stopCamera(); }} title={isArabic ? "نظام المساعدة البصرية الميداني" : "Field visual assist system"} description={isArabic ? "توجيه الكاميرا وتقدير المواجهة مع البلاغات القريبة : تقديري ولا يثبت الحريق" : "Camera guidance & bearing estimate against nearby reports : an estimate, not a fire proof"} closeLabel={isArabic ? "إغلاق الكاميرا ✕" : "CLOSE FEED ✕"} dir={isArabic ? "rtl" : "ltr"} customHeader hideClose suppressEscape preventOutsideDismiss fullscreen className="text-sm">
        <div className="flex min-w-0 flex-col gap-4 text-foreground">

          {/* HUD Top Bar info */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-control-border pb-3">
            <div>
              <div className="flex items-center gap-2">
                <DialogTitle className="text-sm font-semibold text-foreground">
                  {isArabic ? "نظام المساعدة البصرية الميداني" : "Field visual assist system"}
                </DialogTitle>
              </div>
              <p className="text-xs text-muted mt-1">
                {isArabic ? "توجيه الكاميرا وتقدير المواجهة مع البلاغات القريبة : تقديري ولا يثبت الحريق" : "Camera guidance & bearing estimate against nearby reports : an estimate, not a fire proof"}
              </p>
            </div>

            <Button
              variant="secondary"
              type="button"
              onClick={stopCamera}
              className="self-end md:self-auto px-3 py-1.5 bg-panel border border-control-border text-xs rounded-control hover:bg-hover text-foreground font-bold"
            >
              [ {isArabic ? "إغلاق الكاميرا ✕" : "CLOSE FEED ✕"} ]
            </Button>
          </div>

          {/* Camera capture action */}
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              size="icon"
              aria-label={isArabic ? "التقط صورة ميدانية بختم الإحداثيات والوقت" : "Capturer la photo estampillée"}
              type="button"
              onClick={captureSnapshot}
              className="h-14 w-14 bg-panel text-foreground"
              title={isArabic ? "التقط صورة ميدانية بختم الإحداثيات والوقت" : "Capturer la photo estampillée"}
            >
              <Camera className="h-6 w-6 text-foreground" />
            </Button>
            <span className="text-xs text-foreground font-semibold text-center">
              {isArabic ? "انقر لالتقاط صورة ميدانية بختم الإحداثيات والوقت" : "Click shutter to capture stamped photo"}
            </span>
          </div>


          {/* Large Interactive Viewport */}
          <div className="grid min-w-0 gap-4">

            {/* R-31: Reticle, brackets, ruler, and guidance grid restore camera framing cues without implying fire detection. */}
            <div className="relative min-h-48 overflow-hidden border border-phosphor/40 bg-page">
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 bg-[linear-gradient(rgba(51,255,102,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(51,255,102,0.06)_1px,transparent_1px)] bg-size-[32px_32px]">
                <span className="absolute left-1/2 top-0 h-full border-s border-phosphor/30" />
                <span className="absolute top-1/2 left-0 w-full border-t border-phosphor/30" />
                <span className="absolute left-1/2 top-1/2 size-10 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-amber" />
                <span className="absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange" />
                <span className="absolute left-2 top-2 h-5 w-5 border-s-2 border-t-2 border-phosphor" />
                <span className="absolute right-2 top-2 h-5 w-5 border-e-2 border-t-2 border-phosphor" />
                <span className="absolute bottom-2 left-2 h-5 w-5 border-s-2 border-b-2 border-phosphor" />
                <span className="absolute bottom-2 right-2 h-5 w-5 border-e-2 border-b-2 border-phosphor" />
              </div>
              <div aria-hidden="true" className="pointer-events-none absolute end-2 top-1/2 z-20 flex h-3/4 -translate-y-1/2 flex-col justify-between border-e border-amber pe-1 text-xs text-amber">
                <span>+60°</span><span>0°</span><span>-60°</span>
              </div>

            {stream ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="aspect-video max-h-72 w-full rounded-control bg-panel object-contain"
              />
            ) : (
              // Explicit demo fallback: this is never presented as camera or sensor data.
              <div className="flex min-h-24 flex-col justify-center gap-3 border-s-2 border-amber ps-3">
                <div className="text-center">
                  <div className="text-xs text-amber bg-panel border border-control-border py-1.5 px-3 rounded-control inline-block font-bold">
                    {cameraStatus === "unavailable"
                      ? (isArabic ? "الكاميرا غير متاحة : معاينة تجريبية فقط" : "Camera unavailable : demo preview only")
                      : (isArabic ? "معاينة تجريبية : لا توجد بيانات كاميرا حقيقية" : "Demo preview only : no real camera data")}
                  </div>
                </div>

                <p className="text-xs text-muted text-center">
                  {isArabic ? "توجيه بصري تجريبي فقط" : "Visual guidance demo only"}
                </p>
              </div>
            )}
            </div>

            {/* Sensor readout and manual bearing */}
            <div className="flex min-w-0 flex-col items-center border-t border-border pt-3">
              <div className="flex flex-wrap justify-between items-center gap-2 w-full mb-1">
                <span className="flex flex-wrap items-center gap-2 text-xs text-amber">
                  {heading !== null
                    ? (isArabic ? `زاوية اتجاه البوصلة: ${heading}° ${getBearingDirection(heading, isArabic)}` : `Compass bearing: ${heading}° ${getBearingDirection(heading, isArabic)}`)
                    : (isArabic ? "البوصلة: لا توجد بيانات من المستشعر" : "Bearing: no sensor data")}
                  {headingSource === "sensor" && (
                    <span className="bg-elevated text-muted border border-control-border px-1.5 py-0.5 rounded text-xs font-semibold normal-case">
                      {isArabic ? "مستشعر" : "SENSOR"}
                    </span>
                  )}
                  {headingSource === "manual" && (
                    <span className="bg-elevated text-amber border border-amber px-1.5 py-0.5 rounded text-xs font-semibold normal-case">
                      {isArabic ? "ضبط يدوي" : "MANUAL"}
                    </span>
                  )}
                </span>

                {/* Compass guide toggle (there is no fake calibration progress:
                    calibration is a user gesture, not a timer) */}
                <button
                  type="button"
                  onClick={() => setShowCalibrationGuide((v) => !v)}
                  className={`min-h-11 min-w-11 px-2 py-0.5 rounded text-xs font-semibold   transition-colors cursor-pointer ${
                    showCalibrationGuide
                      ? "bg-elevated text-muted border border-control-border"
                      : "bg-panel text-foreground border border-control-border hover:bg-hover"
                  }`}
                >
                  {showCalibrationGuide
                    ? (isArabic ? "إخفاء الدليل" : "Masquer le guide")
                    : (isArabic ? "دليل البوصلة" : "Guide boussole")}
                </button>
              </div>

              {/* Compass guide — static honest instructions */}
              {showCalibrationGuide && (
                <div className="w-full bg-panel border border-border rounded p-2 text-center text-xs space-y-1 my-1.5">
                  <p className="text-muted font-bold">
                    {isArabic ? "كيف تعمل البوصلة؟" : "Comment ça marche ?"}
                  </p>
                  <p className="text-foreground leading-normal">
                    {isArabic
                      ? "تُقرأ الزاوية من مستشعر الاتجاه في جهازك عند توفره. أمسك الهاتف أفقياً وأدر نفسك ببطء لالتقاط الاتجاه الحقيقي. على iOS/Safari قد يُطلب منك إذن الحركة والاتجاه أولاً. إذا لم تظهر بيانات، اسحب المنزلق للضبط اليدوي : وسيُعلَّم ذلك على الصورة."
                      : "La direction provient du capteur d'orientation de l'appareil (s'il existe). Tenez le téléphone à plat et pivotez lentement. Sur iOS/Safari, une permission mouvement/orientation peut être requise. Sans capteur, utilisez le curseur manuel : l'image sera marquée MANUAL."}
                  </p>
                </div>
              )}

              {/* Compass scale slider allowing manual override / calibration */}
              <input
                type="range"
                min="0"
                max="359"
                  value={heading ?? 0}
                  aria-label={isArabic ? "اتجاه يدوي أو قراءة المستشعر" : "Direction manuelle ou lecture du capteur"}
                  aria-valuetext={heading === null ? (isArabic ? "لا توجد قراءة مستشعر؛ القيمة اليدوية غير محددة" : "Aucune lecture capteur ; réglage manuel non défini") : `${heading}°`}
                  onChange={(e) => setManualHeading(parseInt(e.target.value, 10))}
                className="h-11 w-full accent-amber"
              />
              {headingSource === "none" && (
                <p className="text-xs text-muted mt-1 w-full text-center">
                  {isArabic ? "لا مستشعر متاح : اسحب المنزلق للضبط اليدوي (سيُعلَّم ذلك على الصورة)." : "Aucun capteur disponible : glissez pour un réglage manuel (marqué sur la photo)."}
                </p>
              )}
              <div className="flex flex-wrap justify-between gap-2 w-full text-xs text-muted mt-1 font-mono">
                <span>0° N</span>
                <span>45° NE</span>
                <span>90° E</span>
                <span>135° SE</span>
                <span>180° S</span>
                <span>225° SW</span>
                <span>270° W</span>
                <span>315° NW</span>
              </div>
            </div>

            {/* Manual pitch */}
            <div className="flex min-w-0 flex-col border-t border-border pt-3">
              <span id="report-pitch-label" className="text-xs text-muted">
                {isArabic ? "زاوية الارتفاع" : "PITCH"}
              </span>
              <div className="flex-1 flex flex-col items-center justify-center gap-2 w-full">
                <input
                  type="range"
                  min="-60"
                  max="60"
                  value={pitch ?? 0}
                  aria-labelledby="report-pitch-label"
                  onChange={(e) => setManualPitch(parseInt(e.target.value, 10))}
                  className="h-11 w-full accent-amber"
                />
                <span className="text-xs font-bold text-amber mt-1">{pitch !== null ? `${pitch > 0 ? "+" : ""}${pitch}°` : "N/A"}</span>
              </div>
            </div>

            {/* Estimated alignment with nearby reports */}
            <div className="space-y-2 border-s-2 border-control-border ps-3 text-xs">
              <div className="flex items-center gap-1.5 border-b border-border pb-1.5">
                <span className="font-semibold text-foreground text-xs">
                  {isArabic ? "محاذاة بصرية تقديرية" : "Visual alignment (est.)"}
                </span>
              </div>

              {matchedReport ? (
                <div className="space-y-1">
                  <p className="text-muted font-bold flex items-center gap-1">
                    {isArabic ? "بلاغ قريب في هذا الاتجاه" : "Report on this bearing"}
                  </p>
                  <p className="text-foreground font-semibold line-clamp-1">{matchedReport.locationName}</p>
                  <div className="flex justify-between text-xs text-muted mt-1">
                    <span>{isArabic ? "تقدير المطابقة:" : "Match estimate:"}</span>
                    <span className="font-bold text-muted">{safeAlignmentAccuracy}%</span>
                  </div>
                  <p className="text-muted text-xs mt-1 leading-normal">
                    {isArabic
                      ? `بلاغ قائم يتوافق مع الاتجاه والمدى (${safeMatchedDistance} كلم، زاوية ${safeMatchedBearing}°) : مطابقة تقديرية للموقع لا إثبات للمصدر.`
                      : `Signalement existant corrélé en orientation/distance (${safeMatchedDistance} km, bearing ${safeMatchedBearing}°) : correspondance estimée.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-amber font-bold">
                    {isArabic ? "لا بلاغات قريبة" : "No nearby report"}
                  </p>
                  <p className="text-muted leading-normal text-xs">
                    {isArabic
                      ? "لا توجد بلاغات مسجلة ضمن هذا الاتجاه والمدى من موقعك. حدّث نقطة الإرسال من الخريطة أو الـ GPS مباشرة."
                      : "Aucun signalement enregistré dans cet angle et cette portée. Renseignez la position via la carte ou le GPS."}
                  </p>
                  {(!lat || !lng) && (
                    <p className="text-amber font-bold text-xs border-t border-border pt-1 mt-1">
                      {isArabic ? "تنبيه: يلزم تحديد موقعك أولاً" : "GPS coordinates required"}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Telemetry readouts */}
            <div className="flex flex-wrap justify-between gap-3 border-t border-border pt-3 text-xs text-muted">
              <span>GPS: <strong className="text-foreground">{Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) ? `${lat}, ${lng}` : (isArabic ? "غير متاح" : "NOT SET")}</strong></span>
              <span>BEARING: <strong className="text-foreground">{heading !== null ? `${heading}° (${headingSource})` : "N/A"}</strong></span>
              <span>PITCH: <strong className="text-foreground">{pitch !== null ? `${pitch}° (${pitchSource})` : "N/A"}</strong></span>
              <span>STAMP: <strong className="text-muted">{includeTelemetry ? "ACTIVE" : "OFF"}</strong></span>
            </div>

          </div>


        </div>
        </Dialog>
      )}

          {/* Reporter Role Selection (الحماية المدنية / متطوعين معتمدين) */}
          <section className="space-y-3 border-s-2 border-control-border ps-3">
            <div className="block text-xs font-bold text-muted" id="report-reporter-type-label">
              {isArabic ? "الصفة والاعتماد الميداني" : "Qualité du déclarant et accréditation"}
            </div>
            <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2" role="group" aria-labelledby="report-reporter-type-label">
              {[
                { val: "citizen", labelAr: "مواطن", labelFr: "Citoyen" },
                { val: "volunteer", labelAr: "متطوع معتمد", labelFr: "Bénévole" },
                { val: "official", labelAr: "حماية مدنية", labelFr: "Prot. Civile" },
              ].map((item) => (
                <Button
                  key={item.val}
                  variant="secondary"
                  size="md"
                  type="button"
                  onClick={() => {
                    setReporterType(item.val);
                    setReporterBadgeCode("");
                  }}
                  aria-pressed={reporterType === item.val}
                  className={`py-2 px-1 text-center rounded-control border text-xs font-bold cursor-pointer transition-colors ${
                    reporterType === item.val
                      ? "bg-active text-foreground border-amber "
                      : "bg-panel text-foreground border-control-border hover:bg-hover"
                  }`}
                >
                  {isArabic ? item.labelAr : item.labelFr}
                </Button>
              ))}
            </div>

            {reporterType !== "citizen" && (
              <div className="space-y-1.5">
                <Input
                  label={isArabic
                    ? "رمز اعتماد اختياري : يتحقق الخادم من صلاحيته"
                    : "Code d'accréditation facultatif : validé par le serveur"}
                  type="text"
                  value={reporterBadgeCode}
                  maxLength={20}
                  onChange={(e) => setReporterBadgeCode(e.target.value)}
                  placeholder={isArabic ? "أدخل الرمز للتحقق الخادمي" : "Saisir le code à valider par le serveur"}
                  className="w-full bg-panel border-amber py-2 px-3 text-sm text-amber"
                  wrapperClassName="gap-1 text-xs"
                  id="report-badge-code" />
                <p className="text-xs text-amber leading-snug">
                  {isArabic
                    ? "يُرسل الرمز إلى الخادم للتحقق فقط؛ لا يمنح هذا الحقل اعتمادًا أو صلاحية من الواجهة."
                    : "Le code est seulement vérifié par le serveur ; ce champ n'accorde aucune autorité depuis l'interface."}
                </p>
              </div>
            )}
          </section>

          {/* Optional Reporter Info */}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 border-t border-border pt-3">
            <div>
              <Input
                label={isArabic ? "الاسم الكامل (اختياري)" : "Nom (optionnel)"}
                type="text"
                  value={reporterName}
                  maxLength={120}
                  onChange={(e) => setReporterName(e.target.value)}
                placeholder={isArabic ? "مثال: محمد بلخير" : "Ex: Mohamed"}
                className="w-full bg-panel py-1.5 px-2.5 text-xs text-foreground"
                wrapperClassName="gap-1 text-xs"
                id="report-reporter-name" />
            </div>
            <div>
              <Input
                label={isArabic ? "رقم الهاتف (اختياري للطوارئ)" : "N° Téléphone (optionnel)"}
                type="tel"
                  value={reporterPhone}
                  maxLength={30}
                  inputMode="tel"
                  onChange={(e) => setReporterPhone(e.target.value)}
                placeholder="06XXXXXXXX"
                className="w-full bg-panel py-1.5 px-2.5 text-xs text-foreground"
                wrapperClassName="gap-1 text-xs"
                id="report-reporter-phone" />
            </div>
          </div>

          {/* Feedback message and Submit */}
          {errorMsg && (
            <Alert title={errorMsg} variant="danger" className="border-danger bg-elevated p-3 text-xs font-semibold leading-relaxed text-danger lg:col-span-2" />
          )}

          <Button
            variant="primary"
            type="submit"
            disabled={isSubmitting || isCompressing}
            className="w-full min-h-12 text-sm lg:col-span-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {isArabic
                    ? "جاري إرسال البلاغ..."
                    : "Envoi du signalement..."}
                </span>
              </>
            ) : (
              <span>{isArabic ? "بث بلاغ الحريق الآن" : "Envoyer le signalement"}</span>
            )}
          </Button>
        </form>
      )}
    </section>
  );
}
