import { Card } from "./ui/Card";
import { Select } from "./ui/Input";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { useState, useEffect, useCallback, useRef } from "react";
import { ClipboardList, Plus, Trash2, Save, ChevronLeft, ChevronRight, CalendarDays, UserPlus, X, Wrench, AlertTriangle, LogOut, RefreshCw, Building2, ShieldCheck, Copy } from "lucide-react";
import { Language } from "../types";
import { useStaffSession } from "../hooks/useAuth"; // ARC-M33: one shared session truth
import { apiFetch } from "../utils/adminApi"; // W-M10: 15s ceiling on every call
import ConfirmDialog from "./ui/ManagementConfirmDialog";

interface StaffUser {
  agentId: string;
  name: string;
  role: string;
  unitId: string;
  isActive: boolean;
}

interface Personnel {
  agentId: string;
  name: string;
  rank?: string;
}

interface Post {
  id: string;
  labelAr: string;
  labelEn?: string;
  vehicle?: string;
  status: "active" | "standby" | "maintenance";
  personnel: Personnel[];
}

interface RosterDay {
  unitId: string;
  date: string;
  posts: Post[];
  saved: boolean;
}

interface RosterBoardProps {
  lang: Language;
}

// Fix 37b (CodeRabbit Major, review 6034317206): mirror the server's
// toUnitId EXACTLY — `unit-${code.toLowerCase()}`, NO stripping. The Fix 37
// version stripped a leading "unit-" from both sides, which diverges from
// the server in both directions: a raw "UNIT-DZ16" code is accepted
// server-side (unit-unit-dz16) but was hidden client-side, and a raw
// "unit-dz16" code is rejected server-side but was offered. The roster's
// unitId is already canonical (server-canonicalized on GET), so the
// comparison is direct: toUnitId(user code) === roster unitId.
function toCanonicalUnitId(code: string): string {
  return `unit-${String(code ?? "").toLowerCase()}`;
}

function isAssignableToRoster(user: StaffUser, rosterUnitId: string): boolean {
  return user.isActive && user.role === "agent" && toCanonicalUnitId(user.unitId) === rosterUnitId;
}

function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(iso: string, days: number): string {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(iso: string, isArabic: boolean): string {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString(isArabic ? "ar-DZ" : "fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export default function RosterBoard({ lang }: RosterBoardProps) {
  const isArabic = lang === "ar";
  const [date, setDate] = useState(todayISO());
  const [roster, setRoster] = useState<RosterDay | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // ARC-M33: the private probe + local session copy are gone. This board now
  // reads the SAME shared poll as App and StaffManager — one truth, so a
  // 401 here can never claim the session died while the shared one (driving
  // this board's visibility) still says it lives.
  const { session: staffSession, refetch: refetchSession } = useStaffSession();
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [newPost, setNewPost] = useState({ labelAr: "", vehicle: "" });
  const [confirmAction, setConfirmAction] = useState<null | { kind: "copy"; target: string } | { kind: "removePost"; postId: string }>(null);

  const isWritable = staffSession.authenticated && (staffSession.role === "commander" || staffSession.role === "superadmin" || staffSession.role === "admin");

  const isGlobalAdmin = staffSession.role === "admin" || staffSession.role === "superadmin";
  const [units, setUnits] = useState<Array<{ code: string; nameFr: string; nameAr: string }>>([]);
  const [selectedUnit, setSelectedUnit] = useState("");
  const unitQuery = isGlobalAdmin && selectedUnit ? `?unit=${encodeURIComponent(selectedUnit)}` : "";
  const unitRef = useRef(unitQuery);
  unitRef.current = unitQuery;
  useEffect(() => {
    if (!staffSession.authenticated || !isGlobalAdmin) return;
    let cancelled = false;
    void apiFetch("/api/units", "GET").then(async (res) => {
      if (!res.ok) throw new Error("Units unavailable");
      const data: { units: Array<{ code: string; nameFr: string; nameAr: string }> } = await res.json();
      if (cancelled) return;
      setUnits(data.units);
      setSelectedUnit((current) => current || staffSession.unitId || data.units[0]?.code || "");
    }).catch(() => { if (!cancelled) setMsg(isArabic ? "تعذر تحميل الوحدات." : "Impossible de charger les unités."); });
    return () => { cancelled = true; };
  }, [staffSession.authenticated, staffSession.unitId, isGlobalAdmin, isArabic]);

  // Fix 37 (RSTR-4): only assignable accounts are offered. The selector is
  // the only consumer of `staff`; `roster.unitId` is the authority for the
  // unit (server-canonicalized), not the session's unitId (null for a
  // global admin). The selector renders only inside post rows, where the
  // roster is non-null.
  const assignableStaff = roster ? staff.filter((s) => isAssignableToRoster(s, roster.unitId)) : [];

  // ARC-M28: fast date navigation used to let the last *response* win regardless
  // of which request was last — the header could show day N with day N-2 content.
  // Each fetch owns an AbortController; only the current owner may touch state.
  const rosterReqRef = useRef<AbortController | null>(null);
  // Fix 24 (RSTR-1/RSTR-2): the `date` state a mutation closes over is
  // the date AT CALL TIME. After the await, comparing against that closed
  // value proves nothing (it always equals the requested date). This ref
  // is the live date — the only honest post-await comparison.
  const dateRef = useRef(date);
  dateRef.current = date;
  // Fix 24d (CodeRabbit Major 4664428918, PR #155): the closure's `roster`
  // is the render at click time — by the time the POST lands the board may
  // be showing another day's roster. This ref is the LIVE roster — the
  // only honest post-await comparison for it, mirroring dateRef above.
  const rosterRef = useRef(roster);
  rosterRef.current = roster;
  // CodeRabbit (PR #215, R2-#3): the live session identity — the only
  // honest post-await comparison for it, mirroring dateRef/unitRef above.
  // A commander→commander switch leaves `authenticated` true and
  // `unitQuery` "" for both, so neither the load effect's deps nor the
  // save guards (date/unit only) observe it; the board would keep showing
  // the previous commander's roster and a save in flight could install
  // its response over the new session.
  const sessionIdentity = (s: typeof staffSession) =>
    `${s.agentId ?? ""}|${s.unitId ?? ""}|${s.role ?? ""}`;
  const sessionIdentityRef = useRef(sessionIdentity(staffSession));
  sessionIdentityRef.current = sessionIdentity(staffSession);
  // The identity the roster on screen was loaded for; null until the
  // first load.
  const rosterIdentityRef = useRef<string | null>(null);
  // CodeRabbit Major (PR #215): saveRoster used to decide "unsaved
  // changes" by object identity (rosterRef.current !== roster) — but a
  // reload (fetchRoster) also replaces the object, so a pre-save GET
  // landing before the PUT committed was mistaken for a user edit and the
  // committed response was discarded, leaving the pre-save roster editable
  // (a later save could then overwrite the acknowledged changes). Edits
  // are now tracked explicitly: every local mutation bumps this counter
  // and loads do not. A save captures the counter at start; only a bump
  // after that means genuine unsaved changes.
  const rosterEditSeqRef = useRef(0);
  const noteRosterEdit = () => {
    rosterEditSeqRef.current += 1;
  };
  const fetchRoster = useCallback(async () => {
    if (isGlobalAdmin && !selectedUnit) {
      rosterReqRef.current?.abort();
      rosterReqRef.current = null;
      setLoading(false);
      setRoster(null);
      return;
    }
    rosterReqRef.current?.abort();
    const controller = new AbortController();
    rosterReqRef.current = controller;
    const isCurrent = () => rosterReqRef.current === controller;
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/roster/${date}${unitQuery}`, { credentials: "same-origin", signal: controller.signal });
      const data = await res.json();
      if (!isCurrent()) return;
      if (res.ok) {
        setRoster(data);
      } else if (res.status === 401) {
        // ARC-M33: refresh the ONE session truth instead of mutating a local copy.
        void refetchSession();
      } else {
        // Fix 15b (CodeRabbit Major 4654542820, review 6007631774): a failed
        // load used to install an editable empty roster, and saving it after
        // the DB recovered replaced the real day. Leave the roster
        // unavailable and show the load error instead — with roster null the
        // save/copy buttons stay disabled and no post rows render.
        setRoster(null);
        setMsg(isArabic ? "تعذر تحميل الجدول." : "Erreur de chargement.");
      }
    } catch {
      if (!isCurrent()) return; // superseded by a newer fetch
      // Fix 15c (CodeRabbit Major, review 6007713491): like the HTTP-error
      // branch above, a thrown load must also clear the roster — a previously
      // loaded day left in state stays editable, and Save re-enables once
      // loading clears. The isCurrent() check above keeps an older request
      // from clearing newer data.
      setRoster(null);
      setMsg(isArabic ? "تعذر تحميل الجدول." : "Erreur de chargement.");
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [date, isArabic, unitQuery, isGlobalAdmin, selectedUnit]);

  useEffect(() => {
    return () => rosterReqRef.current?.abort();
  }, []);

  useEffect(() => {
    if (staffSession.authenticated) {
      // CodeRabbit (PR #215, R2-#3): a commander→commander switch leaves
      // `authenticated` true and `unitQuery` "" for both, so this effect
      // never re-ran and the previous commander's roster stayed rendered.
      // Depend on the identity fields and drop the old roster before the
      // refetch, so no other identity's day is ever shown as current.
      if (rosterIdentityRef.current !== null && rosterIdentityRef.current !== sessionIdentityRef.current) {
        setRoster(null);
      }
      rosterIdentityRef.current = sessionIdentityRef.current;
      fetchRoster();
    }
  }, [staffSession.authenticated, staffSession.agentId, staffSession.unitId, staffSession.role, fetchRoster]);

  const fetchStaff = useCallback(async () => {
    try {
      const res = await apiFetch("/api/users", "GET");
      if (res.ok) {
        const data = await res.json();
        setStaff(Array.isArray(data.users) ? data.users.filter((u: any) => u.isActive) : []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (isWritable) fetchStaff();
  }, [isWritable, fetchStaff]);

  const saveRoster = async () => {
    if (!roster) return;
    // ARC-M28 second half: the PUT used to target the *current* date state
    // while the body carried whatever roster was loaded — a save issued while
    // another day was loading could write day X's content into day Y. The
    // request now always targets the day the edited roster actually belongs to.
    const rosterDate = roster.date || date;
    if (rosterDate !== date) {
      setMsg(isArabic ? "انتظر انتهاء تحميل اليوم المحدد قبل الحفظ." : "Attendez la fin du chargement avant d'enregistrer.");
      return;
    }
    setSaving(true);
    setMsg(null);
    // Snapshot the edit counter: only edits made AFTER the save starts are
    // unsaved changes (they are not in the PUT body). A reload that lands
    // mid-save replaces the roster object but does not bump the counter.
    const editSeqAtSaveStart = rosterEditSeqRef.current;
    // CodeRabbit (PR #215, R2-#3): capture the issuing identity — the PUT
    // was sent under this session, and its response belongs to it.
    const identityAtSaveStart = sessionIdentityRef.current;
    try {
      const res = await apiFetch(`/api/roster/${rosterDate}${unitQuery}`, "PUT", { posts: roster.posts });
      const data = await res.json();
      // Fix 24 (RSTR-1): the operator may have navigated while the PUT
      // was in flight. The response belongs to rosterDate — if the board
      // is showing another day now, discard it: the new day's GET (fired
      // by the date change) is already loading or loaded, and installing
      // day A's roster under day B's header is the finding.
      if (rosterDate !== dateRef.current || unitRef.current !== unitQuery) return;
      // CodeRabbit (PR #215, R2-#3): same guard for the signed-in identity —
      // if another commander signed in while the PUT was in flight, the
      // response belongs to the old session and must not be installed over
      // the new one's roster.
      if (identityAtSaveStart !== sessionIdentityRef.current) return;
      if (res.ok) {
        // An older GET may still be returning this day's pre-save snapshot.
        // Invalidate its ownership as well as aborting the transport.
        rosterReqRef.current?.abort();
        rosterReqRef.current = null;
        setLoading(false);
        const hasUnsavedChanges = rosterEditSeqRef.current !== editSeqAtSaveStart;
        if (!hasUnsavedChanges) setRoster(data);
        else if (!rosterRef.current || rosterRef.current.date !== dateRef.current) {
          void fetchRoster();
        }
        setMsg(hasUnsavedChanges
          ? (isArabic ? "✓ تم الحفظ، لكن توجد تغييرات غير محفوظة." : "✓ Enregistré, mais des modifications restent à enregistrer.")
          : (isArabic ? "✓ تم حفظ جدول المناوبة." : "✓ Tableau de garde enregistré."));
      } else {
        setMsg(isArabic ? (data.error || "فشل الحفظ") : (data.error || "Échec de l'enregistrement"));
      }
    } catch {
      // Same guard on the failure path — the closure's fetchRoster would
      // target the OLD date and abort the new day's in-flight GET, then
      // load day A under day B's header.
      if (rosterDate !== dateRef.current || unitRef.current !== unitQuery) return;
      // CodeRabbit (PR #215, R2-#3): same identity guard — a save that
      // fails after another commander signed in must not surface its
      // error over the new session's board.
      if (identityAtSaveStart !== sessionIdentityRef.current) return;
      setMsg(isArabic ? "تعذر حفظ الجدول." : "Erreur d'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  const doCopyToNextDay = async (target: string) => {
    const sourceDate = date;
    const sourceUnit = unitQuery;
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/roster/${sourceDate}/copy-to/${target}${sourceUnit}`, "POST");
      const data = await res.json();
      if (sourceDate !== dateRef.current || sourceUnit !== unitRef.current) return;
      if (res.status === 201) {
        setMsg(isArabic ? `✓ نُسخ الجدول إلى ${target}.` : `✓ Copié vers ${target}.`);
        setDate(target);
      } else {
        setMsg(isArabic ? (data.error || "فشل النسخ") : (data.error || "Échec de la copie"));
      }
    } catch {
      if (sourceDate !== dateRef.current || sourceUnit !== unitRef.current) return;
      setMsg(isArabic ? "تعذر النسخ." : "Erreur de copie.");
    } finally {
      setSaving(false);
    }
  };

  const copyToNextDay = () => {
    if (!roster || roster.posts.length === 0) return;
    setConfirmAction({ kind: "copy", target: shiftDate(date, 1) });
  };

  const addPost = async () => {
    if (!newPost.labelAr.trim()) {
      setMsg(isArabic ? "أدخل اسم المنصب." : "Entrez le nom du poste.");
      return;
    }
    const requestedDate = date;
    // CodeRabbit (PR #215, R3-#2): capture the issuing identity — the POST
    // was sent under this session, and its response belongs to it. Mirrors
    // the saveRoster guard (R2-#3).
    const identityAtAddStart = sessionIdentityRef.current;
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/roster/${date}${unitQuery}`, "POST", {
        labelAr: newPost.labelAr.trim(),
        vehicle: newPost.vehicle.trim() || undefined,
        status: "active",
        personnel: [],
      });
      const data = await res.json();
      // CodeRabbit (PR #215, R4-#1): identity guard BEFORE status dispatch —
      // the R3-#2 guard sat inside the success branch only, so a stale
      // HTTP-error response (e.g. 503 with valid JSON) skipped it and its
      // error was displayed on the new commander's board (line 421).
      // Mirrors saveRoster, whose guard already sits before `if (res.ok)`.
      if (identityAtAddStart !== sessionIdentityRef.current) return;
      if (res.ok || res.status === 201) {
        if (requestedDate !== dateRef.current || unitRef.current !== unitQuery) return;
        setNewPost({ labelAr: "", vehicle: "" });
        // Fix 24 (RSTR-2): the POST returns the created post (201 + the
        // post object, server-assigned id). Append it to the LOCAL roster
        // — the old fetchRoster() here reloaded the whole day and silently
        // restored every unsaved personnel/status/removal edit to its last
        // saved version. Only refetch when there is no local roster to
        // merge into, and never when the operator has moved to another day
        // (that day's GET is already in flight — the stale closure's
        // fetchRoster would fetch the OLD day and abort the new load).
        if (!roster) {
          await fetchRoster();
          return;
        }
        // Fix 24d (CodeRabbit Major 4664428918, PR #155): the 24c
        // invalidation ran unconditionally, but the merge updater rejects
        // a live roster from another day — add on A → navigate to B (B
        // loads) → back to A (A's GET in flight) → POST completes: the
        // guard passes and the captured roster is A's, yet the LIVE roster
        // is B's, so the merge is a no-op while the invalidation killed
        // A's GET — the board is stuck showing B's roster under A's header
        // with loading false and no fetch in flight. (Same shape when the
        // live roster is null after a failed B load: an empty board, no
        // error.) Gate the invalidation on the live roster actually being
        // the requested day; otherwise refetch the selected day — the
        // fresh GET reads post-commit and includes the new post, and
        // fetchRoster aborts the stale GET itself. The check must use the
        // live roster ref, NOT the closure's roster: the closure holds the
        // click-time render and would say "matches" even when the live
        // roster is B's.
        if (rosterRef.current?.date !== requestedDate) {
          await fetchRoster();
          return;
        }
        // Fix 24c (CodeRabbit Major 4664210880, PR #155): a same-day GET
        // issued while this POST was in flight (navigate away and back
        // during the POST) can land AFTER the merge and reinstall the day
        // WITHOUT the new post — the server read it before the POST
        // committed — and a later save would then delete the post
        // server-side. Invalidate that read the way fetchRoster does:
        // abort + replace the ref so its isCurrent() goes false. Merely
        // aborting is NOT enough — the ref would still point at the
        // aborted controller, its catch branch would setRoster(null) +
        // show a load error, wiping the merge. And clear loading here:
        // the discarded read's finally only clears it when it is current.
        // (Pre-Fix-24 the trailing fetchRoster() did this invalidation as
        // a side effect; the Fix 24 merge removed it.)
        rosterReqRef.current?.abort();
        rosterReqRef.current = null;
        setLoading(false);
        setRoster((r) =>
          r && r.date === requestedDate
            ? {
                ...r,
                // Fix 24b (CodeRabbit Minor 4663970069, PR #155): a GET
                // issued before the POST can be processed by the server
                // after the POST's write and land first, already containing
                // the new post — appending the POST's copy again would
                // duplicate the row until reload.
                posts: r.posts.some((p) => p.id === data.id) ? r.posts : [...r.posts, data],
              }
            : r
        );
      } else {
        setMsg(isArabic ? (data.error || "فشل إضافة المنصب") : (data.error || "Échec d'ajout"));
      }
    } catch {
      // CodeRabbit (PR #215, R3-#2): same identity guard on the failure
      // path — a post that fails after another commander signed in must
      // not surface its error over the new session's board (mirrors
      // saveRoster).
      if (identityAtAddStart !== sessionIdentityRef.current) return;
      setMsg(isArabic ? "تعذر إضافة المنصب." : "Erreur d'ajout.");
    } finally {
      setSaving(false);
    }
  };

  const removePost = (postId: string) => {
    setConfirmAction({ kind: "removePost", postId });
  };

  const doRemovePost = (postId: string) => {
    if (!roster) return;
    const updated = { ...roster, posts: roster.posts.filter((p) => p.id !== postId) };
    setRoster(updated);
    noteRosterEdit();
    setMsg(isArabic ? "تمت إزالة المنصب — اضغط حفظ لتأكيد التغيير." : "Poste retiré — cliquez Enregistrer pour confirmer.");
  };

  const addPersonnel = (postId: string, agentId: string) => {
    if (!roster) return;
    const agent = staff.find((s) => s.agentId === agentId);
    if (!agent) return;
    // Fix 37 (RSTR-4): the selector filters, but the mutation site must not
    // trust it — a non-agent / wrong-unit id appended here would fail the
    // server's canonicalizePersonnel at save time, and the failure reload
    // would then discard every unsaved edit.
    if (!isAssignableToRoster(agent, roster.unitId)) {
      setMsg(isArabic ? "لا يمكن توزيع هذا الحساب في هذا المنصب." : "Ce compte ne peut pas être affecté à ce poste.");
      return;
    }
    // ARC-M29: the check used to exclude the current post (`p.id !== postId`),
    // so the same agent could be added twice inside one post — a duplicate key
    // render discovered only as a server rejection that wiped unsaved edits.
    const exists = roster.posts.some(
      (p) => p.personnel.some((x) => x.agentId === agentId)
    );
    if (exists) {
      setMsg(isArabic ? "هذا المناوب موزع بالفعل في منصب اليوم." : "Cet agent est déjà affecté aujourd'hui.");
      return;
    }
    const updated = {
      ...roster,
      posts: roster.posts.map((p) =>
        p.id === postId
          ? { ...p, personnel: [...p.personnel, { agentId: agent.agentId, name: agent.name }] }
          : p
      ),
    };
    setRoster(updated);
    noteRosterEdit();
  };

  const removePersonnel = (postId: string, agentId: string) => {
    if (!roster) return;
    const updated = {
      ...roster,
      posts: roster.posts.map((p) =>
        p.id === postId ? { ...p, personnel: p.personnel.filter((x) => x.agentId !== agentId) } : p
      ),
    };
    setRoster(updated);
    noteRosterEdit();
  };

  const updatePersonnel = (postId: string, agentId: string, field: "name" | "rank", value: string) => {
    if (!roster) return;
    noteRosterEdit();
    setRoster((r) => ({
      ...r!,
      posts: r!.posts.map((p) =>
        p.id === postId
          ? {
              ...p,
              personnel: p.personnel.map((x) => {
                if (x.agentId !== agentId) return x;
                // Fix 37 (RSTR-3): clearing a rank sent "" and the server's
                // z.string().min(1) 400d the whole save — and the failure
                // path reloaded the day, discarding every unsaved edit. An
                // empty rank drops the key entirely (omitted from the PUT),
                // which the server accepts as absent. The input still shows
                // "" (person.rank || ""), so the UI is unchanged.
                if (field === "rank" && value.trim() === "") {
                  const { rank: _dropped, ...rest } = x;
                  return rest;
                }
                return { ...x, [field]: value };
              }),
            }
          : p
      ),
    }));
  };

  const setPostStatus = (postId: string, status: Post["status"]) => {
    if (!roster) return;
    const updated = {
      ...roster,
      posts: roster.posts.map((p) => (p.id === postId ? { ...p, status } : p)),
    };
    setRoster(updated);
    noteRosterEdit();
  };

  const handleLogout = () => {
    // CodeRabbit (PR #215, R2-#4): bare fetch() has no timeout — a hung
    // logout used to leave Promise.allSettled unsettled forever and the
    // session state stale. apiFetch applies the shared 15 s ceiling, so
    // an aborted request rejects, allSettled settles, and refetch runs.
    void Promise.allSettled([
      apiFetch("/api/auth/logout", "POST"),
      apiFetch("/api/admin/logout", "POST"),
    ]).finally(() => refetchSession());
    setRoster(null);
  };

  if (!staffSession.authenticated) {
    return (
      <div className="max-w-md mx-auto my-12 bg-zinc-950/80 border border-white/5 rounded-2xl p-8 shadow-[0_10px_50px_rgba(0,0,0,0.8)] text-center space-y-6">
        <div className="mx-auto w-16 h-16 bg-sky-600/10 border border-sky-500/20 rounded-2xl flex items-center justify-center text-sky-400">
          <ClipboardList className="h-8 w-8" />
        </div>
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-100">
            {isArabic ? "جدول مناوبة الوحدة" : "Tableau de Garde"}
          </h2>
          <p className="text-xs text-gray-400 mt-1.5 leading-normal">
            {isArabic
              ? "يتطلب هذا القسم جلسة كادر (قائد وحدة أو مشرف). سجّل الدخول من قسم «الكادر والوحدات» في لوحة المشرف، أو اطلب إنشاء حسابك من قائد وحدتك."
              : "Cette section nécessite une session du personnel (chef d'unité ou superviseur)."}
          </p>
        </div>
        <div className="flex items-center justify-center gap-2 text-[10px] text-gray-400 font-mono">
          <ShieldCheck className="h-3.5 w-3.5 text-sky-500" />
          <span>{isArabic ? "صلاحيات: القراءة لجميع الكادر، التعديل للقادة والمشرفين" : "Lecture: tous · Écriture: chefs & superviseurs"}</span>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-5 w-full animate-fade-in">
      {/* Header */}
      <Card className="bg-zinc-900/50 border border-white/5 p-5 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 bg-sky-600/10 border border-sky-500/20 rounded-xl flex items-center justify-center text-sky-400">
            <ClipboardList className="h-6 w-6" />
          </div>
          <div>
            {isGlobalAdmin && <Select label="" wrapperClassName="min-w-0 [&>label]:sr-only" aria-label={isArabic ? "الوحدة" : "Unité"} value={selectedUnit} onChange={(e) => { setRoster(null); setSelectedUnit(e.target.value); }} className="bg-zinc-900 border border-white/10 rounded p-2">
              <option value="">{isArabic ? "اختر الوحدة" : "Choisir une unité"}</option>
              {units.map((unit) => <option key={unit.code} value={unit.code}>{isArabic ? unit.nameAr : unit.nameFr}</option>)}
            </Select>}
            <h2 className="text-lg font-black text-slate-100 flex items-center gap-2 flex-wrap">
              {isArabic ? "جدول مناوبة الوحدة" : "Tableau de Garde"}
              {staffSession.unitId && (
                <Badge className="bg-sky-700/20 text-sky-300 border border-sky-500/20 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase font-mono">
                  {staffSession.unitId}
                </Badge>
              )}
            </h2>
            <p className="text-xs text-gray-400 mt-1">
              {staffSession.name ? <span className="font-bold text-slate-300">{staffSession.name}</span> : null}
              {staffSession.role ? <span className="text-slate-400"> · {staffSession.role}</span> : null}
              {isWritable
                ? isArabic ? " — وضع التعديل مفعّل" : " — mode édition"
                : isArabic ? " — وضع القراءة فقط" : " — lecture seule"}
            </p>
          </div>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2.5 self-end md:self-auto">
          <Button variant="secondary" type="button"
            onClick={() => { setDate(todayISO()); }}
            className="px-3 py-2 bg-black/40 hover:bg-zinc-800 text-gray-300 rounded-xl border border-white/5 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            <span>{isArabic ? "اليوم" : "Aujourd'hui"}</span>
          </Button>
          <Button variant="secondary" type="button"
            onClick={() => void refetchSession()}
            className="p-2.5 bg-black/40 hover:bg-zinc-800 text-gray-400 hover:text-white rounded-xl border border-white/5 transition-colors cursor-pointer"
            title={isArabic ? "تحديث الجلسة" : "Rafraîchir"}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button variant="secondary" type="button"
            onClick={handleLogout}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>{isArabic ? "خروج" : "Déconnexion"}</span>
          </Button>
        </div>
      </Card>

      {/* Date navigation */}
      <Card className="flex items-center justify-between bg-zinc-900/40 border border-white/5 rounded-xl px-3 py-2.5">
        <Button variant="secondary" type="button"
          onClick={() => setDate((d) => shiftDate(d, -1))}
          className="p-2 bg-black/40 hover:bg-zinc-800 text-gray-400 hover:text-white rounded-lg border border-white/5 cursor-pointer transition-colors"
          title={isArabic ? "اليوم السابق" : "Jour précédent"}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="text-center">
          <p className="text-sm font-black text-slate-100">{formatDate(date, isArabic)}</p>
          <p className="text-[10px] text-gray-400 font-mono">{date}</p>
        </div>
        <Button variant="secondary" type="button"
          onClick={() => setDate((d) => shiftDate(d, 1))}
          className="p-2 bg-black/40 hover:bg-zinc-800 text-gray-400 hover:text-white rounded-lg border border-white/5 cursor-pointer transition-colors"
          title={isArabic ? "اليوم التالي" : "Jour suivant"}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </Card>

      {msg && (
        <p className="text-xs text-slate-300 bg-sky-950/30 border border-sky-500/20 px-3 py-2 rounded-lg flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span>{msg}</span>
        </p>
      )}

      {/* Posts */}
      <div className="space-y-4">
        {!loading && roster && roster.posts.length === 0 && (
          <Card className="text-center py-12 text-xs text-gray-400 bg-zinc-900/30 border border-white/5 rounded-2xl">
            {isArabic
              ? "لا توجد مناصب مسجلة لهذا اليوم بعد. أضف أول منصب بالأسفل."
              : "Aucun poste enregistré pour ce jour. Ajoutez le premier poste ci-dessous."}
          </Card>
        )}

        {roster?.posts.map((post) => (
          <Card key={post.id} className={`bg-zinc-900/40 border rounded-2xl p-4 space-y-3 ${
            post.status === "maintenance" ? "border-amber-500/20" : "border-white/5"
          }`}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                {post.status === "maintenance" ? (
                  <Wrench className="h-4 w-4 text-amber-400 shrink-0" />
                ) : (
                  <Building2 className="h-4 w-4 text-sky-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm text-slate-100 truncate">{post.labelAr}</h3>
                  {post.vehicle && (
                    <p className="text-[10px] text-gray-400 font-mono mt-0.5">{post.vehicle}</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isWritable && (
                  <Select label="" aria-label={isArabic ? "نشط" : "Actif"} wrapperClassName="min-w-0 [&>label]:sr-only"
                    value={post.status}
                    onChange={(e) => setPostStatus(post.id, e.target.value as Post["status"])}
                    className="bg-black/50 border border-white/10 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-300 focus:outline-none cursor-pointer"
                  >
                    <option value="active">{isArabic ? "نشط" : "Actif"}</option>
                    <option value="standby">{isArabic ? "احتياط" : "Réserve"}</option>
                    <option value="maintenance">{isArabic ? "صيانة" : "Maintenance"}</option>
                  </Select>
                )}
                <Badge className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase ${
                  post.status === "active" ? "bg-emerald-500/10 text-emerald-400"
                  : post.status === "standby" ? "bg-amber-500/10 text-amber-400"
                  : "bg-orange-500/10 text-orange-400"
                }`}>
                  {isArabic
                    ? (post.status === "active" ? "نشط" : post.status === "standby" ? "احتياط" : "صيانة")
                    : post.status}
                </Badge>
                {isWritable && (
                  <Button variant="secondary" type="button"
                    onClick={() => removePost(post.id)}
                    className="p-1.5 bg-zinc-900 hover:bg-red-600/25 border border-white/5 text-gray-400 hover:text-red-400 rounded-lg cursor-pointer transition-colors"
                    title={isArabic ? "إزالة المنصب" : "Retirer le poste"}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {/* Personnel — MULTIPLE agents per post */}
            <div className="space-y-2">
              {post.personnel.length === 0 && (
                <p className="text-[10px] text-gray-400">
                  {isArabic ? "لا يوجد مناوبون بعد — أضف من الأسفل." : "Aucun agent affecté — ajoutez ci-dessous."}
                </p>
              )}
              {post.personnel.map((person) => (
                <Card key={person.agentId} className="flex items-center gap-2 bg-black/40 border border-white/5 rounded-lg px-3 py-2">
                  <div className="w-7 h-7 bg-sky-600/10 border border-sky-500/20 rounded-full flex items-center justify-center text-sky-400 text-xs font-black shrink-0">
                    {person.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input label={person.name} wrapperClassName="min-w-0 [&>label]:sr-only"
                      value={person.name}
                      disabled={!isWritable}
                      onChange={(e) => updatePersonnel(post.id, person.agentId, "name", e.target.value)}
                      className="bg-transparent border border-transparent focus:border-white/10 rounded text-xs font-bold text-slate-100 placeholder:text-gray-400 px-1 py-0.5 focus:outline-none disabled:opacity-100"
                    />
                    <div className="flex items-center gap-2">
                      <Input label={isArabic ? "الرتبة/المهمة (سائق، منقذ…)" : "Rang (chauffeur, secouriste…)"} wrapperClassName="min-w-0 [&>label]:sr-only"
                        value={person.rank || ""}
                        disabled={!isWritable}
                        onChange={(e) => updatePersonnel(post.id, person.agentId, "rank", e.target.value)}
                        placeholder={isArabic ? "الرتبة/المهمة (سائق، منقذ…)" : "Rang (chauffeur, secouriste…)"}
                        className="bg-transparent border border-transparent focus:border-white/10 rounded text-[10px] text-gray-300 placeholder:text-gray-400 px-1 py-0.5 focus:outline-none disabled:opacity-100 w-full"
                      />
                    </div>
                  </div>
                  {isWritable && (
                    <Button variant="secondary" type="button"
                      onClick={() => removePersonnel(post.id, person.agentId)}
                      className="p-1 text-gray-400 hover:text-red-400 rounded cursor-pointer transition-colors"
                      title={isArabic ? "إزالة" : "Retirer"}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </Card>
              ))}

              {isWritable && (
                <Card className="flex items-center gap-2 bg-sky-950/10 border border-sky-500/10 rounded-lg px-3 py-2">
                  <UserPlus className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <Select label="" aria-label={isArabic ? "+ أضف مناوباً إلى هذا المنصب" : "+ Ajouter un agent à ce poste"} wrapperClassName="min-w-0 [&>label]:sr-only"
                    value=""
                    onChange={(e) => { if (e.target.value) addPersonnel(post.id, e.target.value); e.target.value = ""; }}
                    className="flex-1 bg-black/50 border border-white/10 rounded-lg px-2 py-1.5 text-[11px] text-slate-300 focus:outline-none cursor-pointer"
                  >
                    <option value="">{isArabic ? "+ أضف مناوباً إلى هذا المنصب" : "+ Ajouter un agent à ce poste"}</option>
                    {assignableStaff.length === 0 ? (
                      <option value="" disabled>
                        {isArabic ? "لا يوجد موظفون متاحون" : "Aucun agent disponible"}
                      </option>
                    ) : (
                      assignableStaff.map((s) => {
                        const alreadyAssigned = roster.posts.some((p) => p.personnel.some((x) => x.agentId === s.agentId));
                        return (
                          <option key={s.agentId} value={s.agentId} disabled={alreadyAssigned}>
                            {s.name} ({s.agentId}){alreadyAssigned ? (isArabic ? " — موزع" : " — affecté") : ""}
                          </option>
                        );
                      })
                    )}
                  </Select>
                </Card>
              )}
            </div>
          </Card>
        ))}

        {/* Add post (writable only) */}
        {isWritable && (
          <Card className="bg-zinc-900/40 border border-dashed border-white/10 rounded-2xl p-4 space-y-3">
            <p className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5 text-sky-400" />
              {isArabic ? "منصب جديد (سيارة، برج مراقبة، نقطة تدخل…)" : "Nouveau poste"}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label={isArabic ? "اسم المنصب (مثال: سيارة إسعاف 1)" : "Nom du poste"} wrapperClassName="min-w-0 [&>label]:sr-only"
                value={newPost.labelAr}
                onChange={(e) => setNewPost((f) => ({ ...f, labelAr: e.target.value }))}
                placeholder={isArabic ? "اسم المنصب (مثال: سيارة إسعاف 1)" : "Nom du poste"}
                className="bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-sky-500/40"
              />
              <Input label={isArabic ? "الوسيلة / الرمز (VSAV-1)" : "Véhicule / code"} wrapperClassName="min-w-0 [&>label]:sr-only"
                value={newPost.vehicle}
                onChange={(e) => setNewPost((f) => ({ ...f, vehicle: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "") }))}
                maxLength={20}
                placeholder={isArabic ? "الوسيلة / الرمز (VSAV-1)" : "Véhicule / code"}
                className="bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-slate-200 placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-sky-500/40"
              />
            </div>
            <Button variant="secondary" type="button"
              onClick={addPost}
              disabled={saving || loading}
              className="px-4 py-2 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{isArabic ? "إضافة المنصب" : "Ajouter le poste"}</span>
            </Button>
          </Card>
        )}
      </div>

      {/* Save bar (writable only) */}
      {isWritable && (
        <Card className="sticky bottom-4 flex-wrap bg-zinc-900/90 backdrop-blur border border-white/10 rounded-2xl p-3 flex items-center justify-between gap-3">
          <p className="text-[10px] text-gray-400">
            {isArabic ? "التغييرات تحفظ يدوياً — تأكد من الحفظ قبل مغادرة اليوم." : "Modifications manuelles — enregistrez avant de quitter."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" type="button"
              onClick={copyToNextDay}
              disabled={saving || !roster || roster.posts.length === 0 || roster.date !== date}
              className="px-4 py-2.5 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
              title={isArabic ? "نسخ مناصب هذا اليوم إلى الغد" : "Copier les postes vers demain"}
            >
              {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{isArabic ? "نسخ إلى الغد" : "Copier demain"}</span>
            </Button>
            <Button variant="secondary" type="button"
              onClick={saveRoster}
              disabled={saving || !roster || loading || (roster ? roster.date !== date : false)}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-lg shadow-emerald-600/20 cursor-pointer transition-all disabled:opacity-50"
            >
              {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>{isArabic ? "حفظ جدول اليوم" : "Enregistrer"}</span>
            </Button>
          </div>
        </Card>
      )}
    </div>

    <ConfirmDialog
      open={confirmAction !== null}
      lang={lang}
      title={isArabic ? "تأكيد العملية" : "Confirmer"}
      message={
        confirmAction?.kind === "copy"
          ? isArabic
            ? // ARC-L19: the endpoint copies the LAST SAVED roster for this day,
              // not the live (possibly unsaved) edits in this board.
              `نسخ آخر نسخة محفوظة لمناصب ${date} إلى ${confirmAction.target}؟ احفظ تعديلاتك أولاً إن أردت نسخها.`
            : `Copier la DERNIÈRE VERSION ENREGISTRÉE des postes de ${date} vers ${confirmAction.target} ? Enregistrez vos modifications d'abord.`
          : isArabic
            ? "إزالة هذا المنصب من الجدول؟ (تظهر بعد الحفظ)"
            : "Retirer ce poste du tableau ? (visible après enregistrement)"
      }
      confirmLabel={isArabic ? "تأكيد" : "Confirmer"}
      danger
      onCancel={() => setConfirmAction(null)}
      onConfirm={() => {
        if (confirmAction?.kind === "copy") {
          void doCopyToNextDay(confirmAction.target);
        } else if (confirmAction?.kind === "removePost") {
          doRemovePost(confirmAction.postId);
        }
        setConfirmAction(null);
      }}
    />
    </>
  );
}
