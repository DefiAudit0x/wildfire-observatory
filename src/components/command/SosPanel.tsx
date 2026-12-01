import { useRef, useState } from "react";
import { Radio, Phone, MapPin, Check, Volume2, AlertTriangle, Clock } from "lucide-react";
import { TrappedSOS } from "../../types";
import { RegisteredTeam } from "./registeredTeams";
import { useNowTick } from "../../hooks/useNowTick";
import { Card, CardTitle } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";

interface SosPanelProps {
  isArabic: boolean;
  sosCalls: TrappedSOS[];
  dispatchLoading: boolean;
  /** v2.3.0: real registered teams only — the hardcoded phantom roster is gone. */
  registeredTeams: RegisteredTeam[];
  teamsLoaded: boolean;
  onDispatch: (sosId: string, teamId: string, notes: string) => Promise<boolean>;
  onResolve: (sos: TrappedSOS) => void;
  onFocusSos: (sos: TrappedSOS) => void;
  onAudioError?: () => void;
}

/**
 * v2.3.0 (simulation purge): getTeamStatusText used to fabricate "✓ وصلت
 * للموقع" exactly 2 minutes after dispatch regardless of reality. The panel
 * now reports only what is known: how long ago the dispatch was issued. The
 * team's true position/status lives in the live roster (RegisteredTeams +
 * map member markers), not in a timer.
 */
function dispatchElapsedText(dispatchedAt: string | number | { seconds?: number } | undefined, isArabic: boolean): string {
  let dispatchedTime = Date.now();
  if (typeof dispatchedAt === "string") {
    dispatchedTime = new Date(dispatchedAt).getTime();
  } else if (typeof dispatchedAt === "number") {
    dispatchedTime = dispatchedAt;
  } else if (dispatchedAt && typeof dispatchedAt === "object" && typeof dispatchedAt.seconds === "number") {
    dispatchedTime = dispatchedAt.seconds * 1000;
  }
  if (isNaN(dispatchedTime)) return isArabic ? "أُرسلت" : "Dépêchée";
  const elapsedMin = Math.max(0, Math.floor((Date.now() - dispatchedTime) / 60000));
  if (elapsedMin < 1) return isArabic ? "أُرسلت الآن" : "Dépêchée à l'instant";
  if (elapsedMin < 60) return isArabic ? `أُرسلت قبل ${elapsedMin} د` : `Dépêchée il y a ${elapsedMin} min`;
  const hours = Math.floor(elapsedMin / 60);
  return isArabic ? `أُرسلت قبل ${hours} س` : `Dépêchée il y a ${hours} h`;
}

export default function SosPanel({ isArabic, sosCalls, dispatchLoading, registeredTeams, teamsLoaded, onDispatch, onResolve, onFocusSos, onAudioError }: SosPanelProps) {
  const [dispatchingSosId, setDispatchingSosId] = useState<string | null>(null);
  const [dispatchType, setDispatchType] = useState<'protection_civile' | 'volunteers'>('protection_civile');
  const [selectedTeam, setSelectedTeam] = useState('');
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const dispatchGenerationRef = useRef(0);
  // ARC-L22: SOS ages froze between polls — a 2-min-old emergency could
  // still read "2 min" many minutes later. Shared tick re-renders ages.
  const now = useNowTick(30_000);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [loadingAudio, setLoadingAudio] = useState<Set<string>>(new Set());
  const loadingAudioRef = useRef(new Set<string>());

  const handleDispatchSubmit = async (sosId: string) => {
    if (!selectedTeam) return;
    setDispatchError(null);
    const generation = ++dispatchGenerationRef.current;
    try {
      const ok = await onDispatch(sosId, selectedTeam, dispatchNotes);
      if (generation !== dispatchGenerationRef.current) return;
      if (ok) {
        setDispatchingSosId(null);
        setSelectedTeam('');
        setDispatchNotes('');
      } else {
        setDispatchError(isArabic ? "لم يُقبل التوجيه. اختر فريقاً متاحاً وأعد المحاولة." : "Affectation non acceptée. Choisissez une équipe disponible et réessayez.");
      }
    } catch {
      if (generation !== dispatchGenerationRef.current) return;
      setDispatchError(isArabic ? "تعذر تأكيد التوجيه. تحقق من الاتصال وأعد المحاولة." : "Affectation non acceptée. Vérifiez la connexion et réessayez.");
    }
  };

  // v2.3.0: real registered teams of the selected type — no hardcoded units.
  const selectableTeams = registeredTeams.filter(
    (t) => t.active !== false && t.type === dispatchType
  );

  const fetchAudio = async (sos: TrappedSOS) => {
    if (audioUrls[sos.id] || loadingAudioRef.current.has(sos.id)) return;
    loadingAudioRef.current.add(sos.id);
    setLoadingAudio((current) => new Set(current).add(sos.id));
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(`/api/sos/${sos.id}`, { credentials: "same-origin", signal: controller.signal });
      if (res.ok) {
        const full = await res.json();
        if (full.audioUrl) {
          setAudioUrls((prev) => ({ ...prev, [sos.id]: full.audioUrl }));
        } else {
          // Fix 34 (SPN-1): an OK response without an audio URL used to fall
          // through silently — the button just went back to its idle label
          // with no feedback. The error channel CentralCommand already wired
          // (onAudioError → error toast) is the right signal here too.
          onAudioError?.();
        }
      } else {
        // Fix 34 (SPN-1): a non-OK response (401/403/404/503) likewise fell
        // through with no branch at all. A 401 here surfaces as the generic
        // audio-load toast, not as a session-expiry event — routing it to
        // the unlock state needs a new prop and is a follow-up (D3).
        onAudioError?.();
      }
    } catch (err) {
      console.error("Failed to load SOS audio:", err);
      onAudioError?.();
    } finally {
      clearTimeout(deadline);
      loadingAudioRef.current.delete(sos.id);
      setLoadingAudio((current) => {
        const next = new Set(current);
        next.delete(sos.id);
        return next;
      });
    }
  };

  const activeSos = sosCalls
    .filter((s) => s.status === "active")
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const activeDispatchTeams = (sosId: string) => registeredTeams.filter((team) =>
    team.active !== false && team.activeMission?.sosId === sosId && team.activeMission.phase !== "cleared"
  );
  const waitingCount = teamsLoaded ? activeSos.filter((s) => activeDispatchTeams(s.id).length === 0).length : 0;

  return (
    <Card variant="status" className="flex flex-col overflow-hidden border-danger p-0 shadow-[0_4px_25px_rgba(0,0,0,0.3)]">
      <div className="flex items-center justify-between border-b border-danger px-4 py-3">
        <div className="flex items-center gap-2">
          <Radio className="size-4 text-danger motion-safe:animate-pulse" aria-hidden="true" />
          <CardTitle className="text-label text-danger-text">
            {isArabic ? "استغاثات SOS النشطة" : "Urgences SOS Actives"}
          </CardTitle>
        </div>
        <div className="flex items-center gap-2">
          {teamsLoaded && waitingCount > 0 && (
            <Badge variant="status" tone="warning" className="text-[10px]">
              {isArabic ? `${waitingCount} بانتظار التوجيه` : `${waitingCount} sans dispatch`}
            </Badge>
          )}
          <Badge variant="severity" tone="danger" className="text-[10px]">{activeSos.length}</Badge>
        </div>
      </div>

      <div className="max-h-[34rem] space-y-3 overflow-y-auto p-3">
        {activeSos.length === 0 ? (
          <p className="py-6 text-center text-label font-bold text-muted">
            🎉 {isArabic ? "لا توجد استغاثات نشطة حالياً" : "Aucun SOS actif"}
          </p>
        ) : (
          activeSos.map((sos) => {
            const matchingTeams = teamsLoaded ? activeDispatchTeams(sos.id) : [];
            const hasDispatch = matchingTeams.length > 0;
            const ageMin = Math.floor((now - new Date(sos.timestamp).getTime()) / 60000);
            return (
              <Card key={sos.id} variant={hasDispatch ? "elevated" : "status"} className="space-y-3 border-danger p-3 text-start">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`size-2 shrink-0 rounded-full ${hasDispatch ? "bg-success" : "bg-danger"} motion-safe:animate-pulse`} aria-hidden="true" />
                    <span className="truncate font-bold text-foreground">{sos.name}</span>
                    {hasDispatch ? (
                      <Badge variant="status" tone="success" className="shrink-0 text-[10px]">🚒 {isArabic ? "فريق موجّه" : "Dispatché"}</Badge>
                    ) : teamsLoaded ? (
                      <Badge variant="status" tone="danger" className="shrink-0 text-[10px]">⚠️ {isArabic ? "بانتظار التوجيه" : "En attente"}</Badge>
                    ) : (
                      <span className="shrink-0 text-[10px] text-muted">{isArabic ? "جارٍ تحميل الفرق…" : "Chargement des équipes…"}</span>
                    )}
                  </div>
                  <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-danger-text">
                    <Clock className="size-3" aria-hidden="true" />
                    {ageMin < 60 ? `${ageMin} ${isArabic ? "د" : "m"}` : new Date(sos.timestamp).toLocaleTimeString()}
                  </span>
                </div>

                {sos.phone && (
                  <div className="flex items-center gap-2 text-label text-muted">
                    <Phone className="size-3 text-danger-text" aria-hidden="true" />
                    <a href={`tel:${sos.phone}`} className="font-mono font-bold text-foreground hover:underline">{sos.phone}</a>
                  </div>
                )}
                {sos.textMessage && <p className="whitespace-pre-wrap break-words text-label text-warning" dir="auto">{sos.textMessage}</p>}

                {sos.audioUrl || audioUrls[sos.id] ? (
                  <div className="space-y-2 rounded-control border border-danger bg-page p-3">
                    <div className="flex items-center justify-between text-label font-bold text-danger-text">
                      <span>{isArabic ? "🔊 الاستغاثة الصوتية المسجلة" : "🔊 Message vocal SOS"}</span>
                      {sos.audioDuration && <span className="font-mono text-muted">{sos.audioDuration}s</span>}
                    </div>
                    <audio controls src={sos.audioUrl || audioUrls[sos.id]} className="h-10 w-full rounded" />
                  </div>
                ) : sos.hasAudio ? (
                  <Button type="button" variant="danger" size="sm" onClick={() => fetchAudio(sos)} disabled={loadingAudio.has(sos.id)} loading={loadingAudio.has(sos.id)} loadingLabel={isArabic ? "جاري التحميل..." : "Chargement..."}>
                    <Volume2 className="size-4" aria-hidden="true" />
                    {isArabic ? "استماع للتسجيل الصوتي" : "Écouter le vocal"}
                  </Button>
                ) : (
                  <p className="text-label italic text-muted">{isArabic ? "بدون تسجيل صوتي" : "Pas de vocal"}</p>
                )}

                {hasDispatch && (
                  <div className="space-y-2 border-t border-border-subtle pt-2">
                    <span className="text-label font-bold text-success">{isArabic ? "الفرق الموجهة:" : "Dépêchés:"}</span>
                    {matchingTeams.map((team) => (
                      <div key={team.teamId} className="flex items-center justify-between gap-2 rounded-control border border-border-subtle bg-page p-2 text-label">
                        <span className="truncate font-bold text-foreground">{team.type === "protection_civile" ? "🚒 " : "💚 "}{isArabic ? team.nameAr : team.name}</span>
                        <Badge variant="status" tone="warning" className="shrink-0 text-[10px]">{dispatchElapsedText(team.activeMission?.since, isArabic)}</Badge>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border-t border-border-subtle pt-2">
                  {dispatchingSosId === sos.id ? (
                    <div className="space-y-3 rounded-control border border-danger bg-page p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-label font-bold text-danger-text">{isArabic ? "توجيه سريع" : "Dispatch"}</span>
                        <Button type="button" variant="ghost" size="sm" onClick={() => { dispatchGenerationRef.current += 1; setDispatchError(null); setDispatchingSosId(null); }}>
                          {isArabic ? "إلغاء" : "Annuler"}
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant={dispatchType === "protection_civile" ? "danger" : "ghost"} size="sm" onClick={() => { setDispatchType("protection_civile"); setSelectedTeam(""); }}>🚒 {isArabic ? "حماية" : "PC"}</Button>
                        <Button type="button" variant={dispatchType === "volunteers" ? "secondary" : "ghost"} size="sm" onClick={() => { setDispatchType("volunteers"); setSelectedTeam(""); }}>💚 {isArabic ? "متطوع" : "VOL"}</Button>
                      </div>
                      <Select label={isArabic ? "اختر فريقًا مسجّلًا" : "Équipe enregistrée..."} value={selectedTeam} onChange={(event) => setSelectedTeam(event.target.value)}>
                        <option value="">{isArabic ? "اختر فريقًا مسجّلًا" : "Équipe enregistrée..."}</option>
                        {selectableTeams.length === 0 && <option value="" disabled>{isArabic ? "لا توجد فرق مسجلة من هذا النوع" : "Aucune équipe enregistrée"}</option>}
                        {selectableTeams.map((team) => <option key={team.teamId} value={team.teamId}>{team.type === "protection_civile" ? "🚒 " : "💚 "}{isArabic ? team.nameAr : team.name}{team.activeMission ? (isArabic ? " — في مهمة" : " — en mission") : ""}</option>)}
                      </Select>
                      <Input label={isArabic ? "تعليمات (اختياري)..." : "Notes (optionnel)..."} value={dispatchNotes} onChange={(event) => setDispatchNotes(event.target.value)} placeholder={isArabic ? "تعليمات (اختياري)..." : "Notes (optionnel)..."} />
                      {dispatchError && <p role="alert" className="text-label text-danger-text">{dispatchError}</p>}
                      <Button type="button" variant="destructive" size="sm" disabled={dispatchLoading || !selectedTeam} onClick={() => void handleDispatchSubmit(sos.id)}>
                        {isArabic ? "إرسال الفرقة" : "Envoyer"}
                      </Button>
                    </div>
                  ) : (
                    <Button type="button" variant="danger" size="sm" className="w-full" onClick={() => { dispatchGenerationRef.current += 1; setDispatchError(null); setDispatchingSosId(sos.id); setDispatchType("protection_civile"); setSelectedTeam(""); setDispatchNotes(""); }}>
                      <Radio className="size-4 text-danger motion-safe:animate-pulse" aria-hidden="true" />
                      {isArabic ? "توجيه نجدة للمحاصر" : "Dépêcher secours"}
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-border-subtle pt-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => onFocusSos(sos)}>
                    <MapPin className="size-4 text-danger" aria-hidden="true" />
                    {isArabic ? "تحديد" : "Cibler"}
                  </Button>
                  <Button type="button" variant="secondary" size="sm" className="border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800" onClick={() => onResolve(sos)}>
                    {/* axe (Phase 8 part 2): the token bg-success (#10b981) fails with
                        EITHER text colour — dark text is 4.35:1 once the resolve
                        dialog's overlay dims the button behind it, white text is
                        2.53:1 on the undimmed token. bg-emerald-700 (#047857) with
                        white text is 5.1:1 undimmed and ~8.7:1 dimmed, and keeps the
                        emerald-700 white-text discipline. */}
                    <Check className="size-4" aria-hidden="true" />
                    {isArabic ? "تم الإنقاذ" : "Sauvé"}
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </Card>
  );
}
