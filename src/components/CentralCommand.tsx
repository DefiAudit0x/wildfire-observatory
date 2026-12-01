import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Report, SatelliteHotspot, Language, TrappedSOS } from "../types";
import { Crown, RefreshCw } from "lucide-react";
import CommandLock from "./command/CommandLock";
import StatCards, { UserLocationData } from "./command/StatCards";
import CommandMap from "./command/CommandMap";
import SosPanel from "./command/SosPanel";
import ActivityFeed from "./command/ActivityFeed";
import RegisteredTeams from "./command/RegisteredTeams";
import ActiveUsersTable from "./command/ActiveUsersTable";
import ReportsTable from "./command/ReportsTable";
import { Button } from "./ui/Button";
import { Card, CardDescription } from "./ui/Card";
import { Badge } from "./ui/Badge";
import { Dialog } from "./ui/Dialog";
import { ToastStackAdapter, useToasts } from "./ui/Toast";
import { cn } from "../lib/cn";
import { RegisteredTeam, MapTeamMember } from "./command/registeredTeams";
import { apiFetch, isSessionExpiry } from "../utils/adminApi";

interface CentralCommandProps {
  reports: Report[];
  satellites: SatelliteHotspot[];
  sosCalls?: TrappedSOS[];
  userLocation: { lat: number; lng: number } | null;
  lang: Language;
  onRefresh?: () => void;
}

interface FocusTarget {
  lat: number;
  lng: number;
  html: string;
}

function esc(value: unknown): string {
  const div = document.createElement("div");
  div.textContent = String(value ?? "");
  return div.innerHTML;
}

export default function CentralCommand({ reports, satellites, sosCalls = [], userLocation, lang, onRefresh }: CentralCommandProps) {
  const [unlocked, setUnlocked] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeUsers, setActiveUsers] = useState<UserLocationData[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [dispatchLoading, setDispatchLoading] = useState(false);
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [fullSos, setFullSos] = useState<TrappedSOS[]>(sosCalls);
  const [registeredTeams, setRegisteredTeams] = useState<RegisteredTeam[]>([]);
  const isArabic = lang === "ar";
  const [confirmResolve, setConfirmResolve] = useState<TrappedSOS | null>(null);
  // Fix 32 (CMD-3): pending SOS for the resolve — a single id suffices (the
  // dialog is the only trigger). Cleared in `finally` on both outcomes, so
  // a failed resolve never wedges the confirm button disabled.
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const { toasts, push } = useToasts();
  // ARC-M32: one error ref used to guard BOTH the SOS and the locations
  // fetchers — the first failure silenced the other's toast until any success
  // reset the shared flag. Each consumer now owns its ref and resets it on its
  // own success.
  const sosErrorRef = useRef(false);
  const locationsErrorRef = useRef(false);
  const reportedFallbackRef = useRef(false);

  const sosFetchSeq = useRef(0);
  const fetchFullSos = useCallback(async () => {
    if (!unlocked) return;
    // Fix 24 (CMD-1): ARC-W1 for the SOS loader — the 15 s poll, the
    // visibility return and the resolve flow can all have a fetch in
    // flight; only the latest-issued one may commit, or a slow response
    // resurrects a just-resolved SOS.
    const seq = ++sosFetchSeq.current;
    try {
      // W-M10: 15s ceiling (apiFetch) — a hung link used to loop the
      // "loading" spinner forever with no error and no retry path.
      const res = await apiFetch("/api/sos/full", "GET");
      if (seq !== sosFetchSeq.current) return;
      if (res.ok) {
        const data = await res.json();
        if (seq !== sosFetchSeq.current) return;
        const source = res.headers.get("X-SOS-Source");
        if (source === "memory_fallback" || source === "partial") {
          // CodeRabbit on PR #213: a memory_fallback snapshot is known
          // incomplete — when the server's Firestore read failed it may
          // not hold a just-acknowledged dispatch, so a wholesale replace
          // would remove it from the UI. Merge instead: snapshot rows win
          // per SOS, but a locally acknowledged dispatch is unioned in
          // (identity teamId + dispatchedAt, as in applyLocalDispatch, so
          // a clear + re-dispatch keeps both entries), and local SOSes
          // absent from the snapshot are kept. The next
          // firestore-sourced poll corrects any staleness this keeps.
          setFullSos((prev) => {
            const snapshot: TrappedSOS[] = Array.isArray(data) ? data : [];
            const snapshotIds = new Set(snapshot.map((s) => s.id));
            const merged = snapshot.map((s) => {
              const local = prev.find((p) => p.id === s.id);
              if (!local?.dispatchedTeams?.length) return s;
              const teams = [...(s.dispatchedTeams ?? [])];
              for (const t of local.dispatchedTeams) {
                const held = teams.some(
                  (x) => x.teamId === t.teamId && x.dispatchedAt === t.dispatchedAt
                );
                if (!held) teams.push(t);
              }
              return { ...s, dispatchedTeams: teams };
            });
            // Partial snapshots have a complete active list, but incomplete history.
            const keptLocal = prev.filter((p) => !snapshotIds.has(p.id) &&
              (source === "memory_fallback" || p.status === "resolved"));
            return [...merged, ...keptLocal];
          });
        } else {
          setFullSos(data);
        }
        sosErrorRef.current = false;
        if (source === "memory_fallback" && !reportedFallbackRef.current) {
          reportedFallbackRef.current = true;
          push(
            isArabic ? "قاعدة بيانات الاستغاثات غير متاحة؛ المعروض حاليًا بيانات محلية مؤقتة." : "Base SOS indisponible : affichage local temporaire.",
            "error"
          );
        } else if (source === "firestore") {
          reportedFallbackRef.current = false;
        }
      } else if (!sosErrorRef.current) {
        sosErrorRef.current = true;
        push(isArabic ? "تعذر جلب قائمة الاستغاثات" : "Impossible de charger les SOS", "error");
      }
    } catch (err) {
      console.error("Failed to fetch full SOS list:", err);
      if (seq !== sosFetchSeq.current) return;
      if (!sosErrorRef.current) {
        sosErrorRef.current = true;
        push(isArabic ? "تعذر جلب قائمة الاستغاثات" : "Impossible de charger les SOS", "error");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked]);

  const locationsFetchSeq = useRef(0);
  const fetchUserLocations = useCallback(async () => {
    // Fix 24 (CMD-1): same latest-wins rule for the locations loader.
    const seq = ++locationsFetchSeq.current;
    setLoadingUsers(true);
    try {
      // W-M10: 15s ceiling — see fetchFullSos.
      const res = await apiFetch("/api/locations", "GET");
      if (seq !== locationsFetchSeq.current) return;
      if (res.ok) {
        const data = await res.json();
        if (seq !== locationsFetchSeq.current) return;
        setActiveUsers(data);
        locationsErrorRef.current = false;
      } else if (!locationsErrorRef.current) {
        locationsErrorRef.current = true;
        push(isArabic ? "تعذر جلب مواقع المستخدمين" : "Failed to load user locations", "error");
      }
      // The parent refresh belongs to the latest fetch only — a stale
      // success must not re-trigger it.
      if (seq === locationsFetchSeq.current && onRefresh) {
        onRefresh();
      }
    } catch (err) {
      console.error("Failed to fetch user locations:", err);
      if (seq !== locationsFetchSeq.current) return;
      if (!locationsErrorRef.current) {
        locationsErrorRef.current = true;
        push(isArabic ? "تعذر جلب مواقع المستخدمين" : "Failed to load user locations", "error");
      }
    } finally {
      // Only the latest fetch clears the spinner — mirror the teams
      // fetcher's `if (seq === teamsFetchSeq.current) setTeamsRefreshing(false)`.
      if (seq === locationsFetchSeq.current) setLoadingUsers(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRefresh]);

  const teamsFetchSeq = useRef(0);
  // B3 + W4: the panel can request inactive teams (deactivate/activate levers),
  // and the header shows whether a roster fetch is in flight + when data last
  // landed — an operator staring at a stale map mid-emergency can tell.
  const [showInactiveTeams, setShowInactiveTeams] = useState(false);
  const [teamsRefreshing, setTeamsRefreshing] = useState(false);
  const [teamsLastUpdated, setTeamsLastUpdated] = useState<number | null>(null);
  const fetchRegisteredTeams = useCallback(async (includeInactive?: boolean) => {
    if (!unlocked) return;
    const wantInactive = includeInactive ?? showInactiveTeams;
    // ARC-W1: this fetcher fires from three unsynchronized paths (the 15s
    // interval, post-dispatch refresh, onTeamsChanged). A slow response from
    // an EARLIER fetch used to land last and clobber fresher state — hiding a
    // just-reported mission, resurrecting a removed member chip. Only the
    // latest-issued fetch may commit state.
    const seq = ++teamsFetchSeq.current;
    setTeamsRefreshing(true);
    try {
      const res = await apiFetch(`/api/teams${wantInactive ? "?includeInactive=1" : ""}`, "GET");
      if (seq !== teamsFetchSeq.current) return;
      if (res.ok) {
        const data = (await res.json()) as RegisteredTeam[];
        if (seq !== teamsFetchSeq.current) return;
        if (Array.isArray(data)) {
          setRegisteredTeams(data);
          setTeamsLastUpdated(Date.now());
        }
      } else if (isSessionExpiry(res)) {
        setUnlocked(false);
      }
      // Silent on transient errors: the next 15s poll recovers on its own.
    } catch {
      // Network hiccup — the poll loop retries.
    } finally {
      if (seq === teamsFetchSeq.current) setTeamsRefreshing(false);
    }
  }, [unlocked, showInactiveTeams]);

  // Fix 32 (CMD-2): the header Refresh called only fetchUserLocations — the
  // SOS list and the team roster are independent local state (fullSos is a
  // snapshot initialized once from props, never re-synced), so they stayed
  // up to 15 s stale after a manual refresh. The 15 s poll already calls
  // all three loaders; the button now does the same. No double parent
  // refresh: only the locations loader calls onRefresh.
  const refreshAll = useCallback(() => {
    fetchFullSos();
    fetchUserLocations();
    fetchRegisteredTeams();
  }, [fetchFullSos, fetchUserLocations, fetchRegisteredTeams]);

  useEffect(() => {
    if (unlocked) {
      fetchFullSos();
      fetchUserLocations();
      fetchRegisteredTeams();
      // W-M11: the 15s poll used to run while the tab was HIDDEN — 3
      // endpoints every 15s burning battery/data through long shifts for
      // nobody. The poll pauses when document.hidden and a visibilitychange
      // listener refreshes immediately when the operator comes back, so the
      // map is never stale on return.
      const interval = setInterval(() => {
        if (document.hidden) return;
        fetchFullSos();
        fetchUserLocations();
        fetchRegisteredTeams();
      }, 15000);
      const onVisibility = () => {
        if (!document.hidden && unlocked) {
          fetchFullSos();
          fetchUserLocations();
          fetchRegisteredTeams();
        }
      };
      document.addEventListener("visibilitychange", onVisibility);
      return () => {
        clearInterval(interval);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }
  }, [unlocked, fetchFullSos, fetchUserLocations, fetchRegisteredTeams]);

  useEffect(() => {
    let cancelled = false;
    const probeSession = async () => {
      try {
        // W-M10: 15s ceiling — the probe gated the whole panel behind a
        // spinner with no timeout before.
        const res = await apiFetch("/api/admin/session", "GET");
        if (cancelled) return;
        if (res.ok) {
          setUnlocked(true);
        }
      } catch {
        // no session
      } finally {
        if (!cancelled) setAuthChecking(false);
      }
    };
    probeSession();
    return () => {
      cancelled = true;
    };
  }, []);

  // v2.3.0 (simulation purge): getTeamsStatusAndPositions — the six phantom
  // units that glided toward SOS calls on a fabricated 2-minute timer — is
  // gone. Every team surface below reads the live registered-team roster.
  // Memoized: the map's marker effect rebuilds on identity change — without
  // this, every unrelated CentralCommand render would churn the layer too.
  const mapTeamMembers: MapTeamMember[] = useMemo(
    () =>
      registeredTeams.flatMap((team) =>
        team.members
          .filter((m) => m.lat !== null && m.lng !== null)
          .map((m) => ({
            memberId: m.memberId,
            name: m.name,
            online: m.online,
            lat: m.lat as number,
            lng: m.lng as number,
            accuracy: m.accuracy,
            speed: m.speed,
            batteryPct: m.batteryPct,
            lastSeen: m.lastSeenAt,
            trail: m.trail,
            teamId: team.teamId,
            teamName: isArabic ? team.nameAr : team.name,
            teamType: team.type,
          }))
      ),
    [registeredTeams, isArabic]
  );

  const handleUnlocked = () => {
    setUnlocked(true);
  };

  const applyLocalDispatch = (sosId: string, dispatchItem: any) => {
    // Bridge only this acknowledgement to the next successful roster snapshot.
    // Failed refreshes retain it; setRegisteredTeams(data) replaces it on success.
    const teamId = dispatchItem?.teamId as string | undefined;
    const dispatchedAt = dispatchItem?.dispatchedAt as string | undefined;
    const since = dispatchedAt ? Date.parse(dispatchedAt) : NaN;
    if (teamId && Number.isFinite(since)) {
      setRegisteredTeams((prev) => prev.map((team) => team.teamId === teamId
        ? { ...team, activeMission: { sosId, phase: "en_route", since } }
        : team));
    }
    // Fix 43c (CodeRabbit 6040115063): reconcile by stable identity
    // (teamId + dispatchedAt), not by teamId alone. teamId does not
    // identify a dispatch: after clear + re-dispatch the server holds TWO
    // entries for the same team, and the 43b teamId-only replace collapsed
    // them — a fresh dispatch lost the earlier entry, and a replay of the
    // second overwrote the first too. A fresh dispatch (a dispatchedAt no
    // local entry has) appends; a replay (the same dispatchedAt) replaces
    // only its own entry. An item without teamId or dispatchedAt (the raw
    // request-body fallback) still appends.
    setFullSos((prev) =>
      prev.map((s) => {
        if (s.id !== sosId) return s;
        const teams = s.dispatchedTeams || [];
        const teamId = dispatchItem?.teamId as string | undefined;
        const dispatchedAt = dispatchItem?.dispatchedAt as string | undefined;
        if (teamId && dispatchedAt) {
          const idx = teams.findIndex((t) => t.teamId === teamId && t.dispatchedAt === dispatchedAt);
          if (idx >= 0) {
            const next = [...teams];
            next[idx] = dispatchItem;
            return { ...s, dispatchedTeams: next };
          }
        }
        return { ...s, dispatchedTeams: [...teams, dispatchItem] };
      })
    );
  };

  const sendDispatchRequest = async (sosId: string, body: any): Promise<boolean> => {
    try {
      // ARC-W2 + ARC-R7: this was a raw fetch — a dead session came back as a
      // generic failure ("فريق مشغول" lie, no relock) and a hung link wedged
      // the dispatch button for minutes. It now rides apiFetch (15s ceiling)
      // and routes 401 through the one session-expiry classifier (ARC-M33).
      const res = await apiFetch(`/api/sos/${encodeURIComponent(sosId)}/dispatch`, "POST", body);
      if (isSessionExpiry(res)) {
        setUnlocked(false);
        return false;
      }
      if (res.ok) {
        const data = await res.json().catch(() => null);
        // A GET started before this acknowledgement cannot replace it.
        sosFetchSeq.current += 1;
        teamsFetchSeq.current += 1;
        applyLocalDispatch(sosId, data?.dispatch || body);
        // CodeRabbit on PR #213: the rendered list is local `fullSos`,
        // refreshed only by fetchFullSos() — NOT by onRefresh (App
        // fetchData). Without a fresh fetch here, a new SOS B inside the
        // discarded GET stays hidden until the next 15 s poll. The fresh
        // fetch carries the next sequence number, so it cannot be
        // invalidated by the bump above; it replaces the optimistic entry
        // with the server state, which includes this dispatch.
        void fetchFullSos();
        if (onRefresh) onRefresh();
        return true;
      }
      return false;
    } catch (err) {
      console.error("Dispatch request failed:", err);
      return false;
    }
  };

  // v2.3.0: single dispatch path — a REGISTERED team by server identity.
  // The legacy free-text dispatch (phantom unit names) was removed with the
  // simulated tables; the server now rejects anything but teamId.
  const handleDispatchRegistered = async (sosId: string, teamId: string, notes: string): Promise<boolean> => {
    setDispatchLoading(true);
    try {
      const ok = await sendDispatchRequest(sosId, { teamId, notes: notes || "" });
      // ARC-W1: refresh on BOTH outcomes — a 409 usually means another tab
      // dispatched this team first, and the operator's roster is stale.
      await fetchRegisteredTeams();
      return ok;
    } finally {
      setDispatchLoading(false);
    }
  };

  const handleTargetMember = (teamId: string, memberId: string) => {
    const team = registeredTeams.find((t) => t.teamId === teamId);
    const member = team?.members.find((m) => m.memberId === memberId);
    if (!team || !member || member.lat === null || member.lng === null) return;
    setFocus({
      lat: member.lat,
      lng: member.lng,
      html: `
        <div class="text-xs font-mono p-1 text-slate-100" dir="${isArabic ? "rtl" : "ltr"}">
          <strong class="text-amber-400">⌖ ${esc(member.name)}</strong><br/>
          <span class="text-slate-300">${esc(isArabic ? team.nameAr : team.name)}</span><br/>
          <span class="text-gray-400 text-[10px]">GPS: ${member.lat.toFixed(5)}, ${member.lng.toFixed(5)}</span>
        </div>
      `,
    });
  };

  // Fix 32 (CMD-3): the resolve rode a raw fetch (no timeout, no pending
  // state) and the confirmation dialog closed before the request was even
  // awaited — the same SOS could be confirmed again while the first resolve
  // was stalled. It now rides the bounded helper, tracks the pending SOS,
  // and keeps the dialog open until the request settles.
  const handleResolveSos = async (sos: TrappedSOS) => {
    if (resolvingId === sos.id) return;
    setResolvingId(sos.id);
    try {
      const res = await apiFetch(`/api/sos/${encodeURIComponent(sos.id)}/resolve`, "POST");
      if (res.ok) {
        if (onRefresh) onRefresh();
        // Fix 24 (CMD-1): the resolve's local removal is not enough on its
        // own — a GET issued before the resolve can land after it and
        // reinstall the resolved SOS (the finding's exact interleaving).
        // Bumping the SOS sequence invalidates every in-flight SOS fetch,
        // so only a fetch issued after the resolve may commit; the next
        // 15 s poll refetches the fresh list.
        sosFetchSeq.current++;
        setFullSos((prev) => prev.filter((s) => s.id !== sos.id));
        push(isArabic ? `تم إثبات النجدة — ${sos.name} بأمان` : `SOS résolu — ${sos.name} sain et sauf`);
        // Fix 32b (CodeRabbit review 6031586408, Minor 2): close only when
        // the completed SOS is still the selected one — the operator may
        // have cancelled this dialog and opened another SOS's while the
        // request was in flight, and an unconditional close would dismiss
        // the other dialog even though that SOS was never resolved.
        setConfirmResolve((current) => (current?.id === sos.id ? null : current));
      } else if (isSessionExpiry(res)) {
        setUnlocked(false);
      } else {
        push(isArabic ? "فشل حل الاستغاثة" : "Échec de résolution du SOS", "error");
        // dialog stays open — the operator can retry in place
      }
    } catch (err) {
      console.error(err);
      push(isArabic ? "فشل حل الاستغاثة" : "Échec de résolution du SOS", "error");
    } finally {
      setResolvingId(null);
    }
  };

  const handleFocusSos = (sos: TrappedSOS) => {
    // Fix 43 (SOS-5): a no-fix SOS has no coordinates to focus on.
    if (sos.lat == null || sos.lng == null) return;
    setFocus({
      lat: sos.lat,
      lng: sos.lng,
      html: `
        <div class="text-xs font-mono">
          <strong style="color:#ef4444;">🚨 SOS: ${esc(sos.name)}</strong><br/>
          ${sos.phone ? `Tél: ${esc(sos.phone)}` : ""}
        </div>
      `,
    });
  };

  if (authChecking) {
    return (
      <div className="col-span-12 max-w-md mx-auto mt-12">
        <Card variant="status" role="status" className="p-8 shadow-[0_8px_40px_rgba(0,0,0,0.6)] text-center space-y-4">
          <div className="mx-auto w-12 h-12 bg-zinc-800 rounded-2xl flex items-center justify-center">
            <RefreshCw aria-hidden="true" className="h-6 w-6 text-warning animate-spin" />
          </div>
          <CardDescription>{isArabic ? "جارٍ التحقق من الجلسة..." : "Vérification de la session..."}</CardDescription>
        </Card>
      </div>
    );
  }

  if (!unlocked) {
    return <CommandLock lang={lang} onUnlocked={handleUnlocked} />;
  }

  return (
    <section className="col-span-12 min-w-0 space-y-4" aria-labelledby="central-command-title">
      {/* Header */}
      <Card variant="page" className="bg-gradient-to-r from-amber-950/40 via-zinc-950 to-amber-950/40 border-amber-500/10 md:p-6 shadow-[0_4px_30px_rgba(0,0,0,0.5)]">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="shrink-0 h-10 w-10 bg-gradient-to-br from-amber-600 to-yellow-500 rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(251,191,36,0.15)]">
              <Crown aria-hidden="true" className="h-6 w-6 text-zinc-950" />
            </div>
            <div className="min-w-0">
              <h2 id="central-command-title" className="font-extrabold text-lg text-warning flex flex-wrap items-center gap-2">
                {isArabic ? "القيادة المركزية" : "Commandement Central"}
                <Badge variant="role" tone="warning" className="bg-amber-500/10 text-[9px] px-1.5 py-0.5 rounded-full border-amber-500/20">
                  SUPER ADMIN
                </Badge>
              </h2>
              <CardDescription className="text-[10px]">
                {isArabic ? "رؤية شاملة — كل المستخدمين، كل البلاغات، كل البؤر" : "Vision globale — Tous les utilisateurs, tous les signalements, tous les foyers"}
              </CardDescription>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={refreshAll}
            disabled={loadingUsers}
            className="bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/20 text-warning text-xs"
          >
            <RefreshCw aria-hidden="true" className={cn("h-3 w-3", loadingUsers && "animate-spin")} />
            {isArabic ? "تحديث" : "Rafraîchir"}
          </Button>
        </div>
      </Card>

      <StatCards
        isArabic={isArabic}
        reports={reports}
        satellites={satellites}
        sosCalls={fullSos}
        activeUsers={activeUsers}
        registeredTeams={registeredTeams}
      />

      {/* Map + Activity Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <CommandMap
          isArabic={isArabic}
          satellites={satellites}
          activeUsers={activeUsers}
          reports={reports}
          sosCalls={fullSos}
          teamMembers={mapTeamMembers}
          focus={focus}
        />

        {/* Dual-Panel Sidebar: Active SOS alerts + Activity Feed */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <SosPanel
            isArabic={isArabic}
            sosCalls={fullSos}
            dispatchLoading={dispatchLoading}
            registeredTeams={registeredTeams}
            teamsLoaded={teamsLastUpdated !== null}
            onDispatch={handleDispatchRegistered}
            onResolve={(sos) => setConfirmResolve(sos)}
            onFocusSos={handleFocusSos}
            onAudioError={() => push(isArabic ? "تعذر تحميل التسجيل الصوتي" : "Impossible de charger l'audio", "error")}
          />
          <ActivityFeed isArabic={isArabic} reports={reports} />
        </div>
      </div>

      {/* Rescue & Support Teams Panel — the real registered roster (v2.3.0:
          the simulated dispatch table that used to sit below was removed) */}
      <RegisteredTeams
        isArabic={isArabic}
        teams={registeredTeams}
        sosCalls={fullSos}
        dispatchLoading={dispatchLoading}
        refreshing={teamsRefreshing}
        lastUpdated={teamsLastUpdated}
        showInactive={showInactiveTeams}
        onToggleInactive={() => {
          const next = !showInactiveTeams;
          setShowInactiveTeams(next);
          void fetchRegisteredTeams(next);
        }}
        onDispatch={(teamId, sosId, notes) => handleDispatchRegistered(sosId, teamId, notes)}
        onTargetMember={handleTargetMember}
        onTeamsChanged={fetchRegisteredTeams}
        onSessionExpired={() => setUnlocked(false)}
        notify={push}
      />

      {/* Full Reports Registry */}
      <ReportsTable
        isArabic={isArabic}
        reports={reports}
        onChanged={onRefresh || (() => {})}
        notify={push}
      />

      {/* User Locations Table */}
      <ActiveUsersTable isArabic={isArabic} activeUsers={activeUsers} />
      <Dialog
        open={confirmResolve !== null}
        title={isArabic ? "تأكيد الإثبات" : "Confirmer le sauvetage"}
        description={confirmResolve
          ? (isArabic ? `هل تم إنقاذ ${confirmResolve.name} وحل الاستغاثة؟` : `Marquer ${confirmResolve.name} comme secouru ?`)
          : ""}
        closeLabel={isArabic ? "إلغاء" : "Annuler"}
        hideClose
        dir={isArabic ? "rtl" : "ltr"}
        onCancel={() => setConfirmResolve(null)}
      >
        <div className="flex flex-wrap justify-end gap-2.5">
          <Button variant="secondary" onClick={() => setConfirmResolve(null)}>
            {isArabic ? "إلغاء" : "Annuler"}
          </Button>
          <Button
            variant="secondary"
            className="border-emerald-500/20 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600/25"
            disabled={resolvingId !== null}
            onClick={() => {
              const sos = confirmResolve;
              if (sos) handleResolveSos(sos);
            }}
          >
            {isArabic ? "تم الإنقاذ" : "Secouru"}
          </Button>
        </div>
      </Dialog>
      <ToastStackAdapter toasts={toasts} />
    </section>
  );
}
