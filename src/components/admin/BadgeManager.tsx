import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Input } from "../ui/Input";
import { Select } from "../ui/Input";
import { Badge } from "../ui/Badge";
import { useState, useEffect, useCallback, useRef } from "react";
import { BadgeCheck, Plus, Trash2, RefreshCw, ToggleLeft, ToggleRight, Save, X, AlertTriangle, Users, Activity, Ban, TimerOff, Gauge } from "lucide-react";
import { Language } from "../../types";
import { apiFetch } from "../../utils/adminApi"; // ARC-L21: one shared admin/staff fetch helper
import ConfirmDialog from "../ui/ManagementConfirmDialog";
import { ADMIN_CONNECTION_ERROR } from "./adminStrings";

interface Badge {
  code: string;
  ownerName?: string;
  type?: string;
  wilaya?: string;
  phone?: string;
  isActive?: boolean;
  usedCount?: number;
  maxUses?: number | null;
  expiresAt?: string;
  createdAt?: string;
}

interface Analytics {
  total: number;
  active: number;
  inactive: number;
  expired: number;
  capReached: number;
  totalUsage: number;
  byType: Record<string, number>;
  byWilaya: Record<string, number>;
  topUsed: { code: string; ownerName?: string; usedCount: number; maxUses?: number }[];
}

interface BadgeManagerProps {
  lang: Language;
  onAuthError: (res: Response) => boolean;
}

interface EditState {
  ownerName: string;
  type: string;
  wilaya: string;
  maxUses: string;
  expiresAt: string;
}

const EMPTY_FORM = { code: "", ownerName: "", type: "volunteer", wilaya: "", phone: "", maxUses: "", expiresAt: "" };

/**
 * ARC-L23: <input type="datetime-local"> yields a bare "YYYY-MM-DDTHH:mm"
 * with NO timezone. The old code shipped that string to the server, so the
 * UTC server parsed "08:00" as 08:00Z and a badge created by an Algiers
 * manager died one hour before its intended expiry. Both directions now
 * convert explicitly: local input -> UTC ISO on write, UTC ISO -> local
 * datetime-local value on the edit round-trip.
 */
function toUtcIso(value: string): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function toDatetimeLocalValue(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso; // legacy/bare value: pass through
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function BadgeManager({ lang, onAuthError }: BadgeManagerProps) {
  const isArabic = lang === "ar";
  const [badges, setBadges] = useState<Badge[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditState>({ ownerName: "", type: "", wilaya: "", maxUses: "", expiresAt: "" });
  // Fix 33b (CodeRabbit review 6032151179, Major): the clear decision must be
  // snapshotted when the edit opens. The old code read the live `badges`
  // array at save time, but `loadAll` replaces it on every refresh while the
  // edit form stays open — a limit added mid-edit made an unrelated save
  // with an empty field send a clear for a limit the operator never touched.
  const editSnapshotRef = useRef<{ hadMaxUses: boolean; hadExpiresAt: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Badge | null>(null);

  // ARC-M27 fix: onAuthError is an inline prop recreated on every parent
  // render, so its identity in this dependency array re-ran loadAll on EVERY
  // keystroke typed anywhere in the admin panel. The latest callback lives in
  // a ref; the effect fires on genuine mount/language changes only.
  const onAuthErrorRef = useRef(onAuthError);
  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
  });

  const loadSeqRef = useRef(0);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [bRes, aRes] = await Promise.all([
        apiFetch("/api/badges", "GET"),
        apiFetch("/api/badges/analytics", "GET"),
      ]);
      if (seq !== loadSeqRef.current) return;
      if (bRes.ok) {
        const data = await bRes.json();
        if (seq !== loadSeqRef.current) return;
        setBadges(Array.isArray(data) ? data : []);
      } else if (!onAuthErrorRef.current(bRes) && seq === loadSeqRef.current) {
        setLoadError(isArabic ? "تعذر تحميل البادجات" : "Impossible de charger les badges");
      }
      if (aRes.ok) {
        const data = await aRes.json();
        if (seq !== loadSeqRef.current) return;
        setAnalytics(data);
      } else if (!onAuthErrorRef.current(aRes) && seq === loadSeqRef.current) {
        setLoadError(isArabic ? "تعذر تحميل إحصاءات البادجات" : "Impossible de charger les statistiques des badges");
      }
    } catch (err) {
      console.error("Failed to load badges", err);
      if (seq === loadSeqRef.current) {
        setLoadError(isArabic ? "تعذر تحميل بيانات البادجات" : "Impossible de charger les données des badges");
      }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [isArabic]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const maxUses = form.maxUses ? parseInt(form.maxUses, 10) : undefined;
    try {
      const res = await apiFetch("/api/badges", "POST", {
        code: form.code.trim(),
        ownerName: form.ownerName.trim(),
        type: form.type.trim(),
        wilaya: form.wilaya.trim(),
        phone: form.phone.trim() || undefined,
        maxUses,
        expiresAt: toUtcIso(form.expiresAt),
      });
      if (res.ok || res.status === 201) {
        setForm(EMPTY_FORM);
        await loadAll();
        setMsg(isArabic ? "✓ تم إنشاء البادج." : "✓ Badge créé.");
      } else if (!onAuthError(res)) {
        const data = await res.json().catch(() => ({}));
        setMsg(isArabic ? (data.error || "فشل الإنشاء") : (data.error || "Échec de la création"));
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (badge: Badge) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/badges/${encodeURIComponent(badge.code)}/toggle`, "POST");
      if (res.ok) {
        await loadAll();
      } else if (!onAuthError(res)) {
        setMsg(isArabic ? "فشل التبديل" : "Échec du changement d'état");
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (badge: Badge) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/badges/${encodeURIComponent(badge.code)}`, "DELETE");
      if (res.ok) {
        await loadAll();
        setMsg(isArabic ? "✓ تم حذف البادج." : "✓ Badge supprimé.");
      } else if (!onAuthError(res)) {
        setMsg(isArabic ? "فشل الحذف" : "Échec de la suppression");
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (badge: Badge) => {
    setEditingCode(badge.code);
    // Fix 33b (CodeRabbit review 6032151179, Minor): a stored `null` cap is
    // the normal uncapped state (POST writes `?? null`), but the old code
    // seeded it as the string "null" — the field displayed `null`, and an
    // untouched save sent `maxUses: null`. Only a real number seeds the field.
    editSnapshotRef.current = {
      hadMaxUses: typeof badge.maxUses === "number",
      hadExpiresAt: Boolean(badge.expiresAt),
    };
    setEditForm({
      ownerName: badge.ownerName || "",
      type: badge.type || "",
      wilaya: badge.wilaya || "",
      maxUses: typeof badge.maxUses === "number" ? String(badge.maxUses) : "",
      expiresAt: toDatetimeLocalValue(badge.expiresAt || undefined),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCode) return;
    setBusy(true);
    setMsg(null);
    // Fix 33 (BDG-1): clearing the expiry/cap used to send `undefined`, which
    // JSON drops — the server kept the old limit and still returned 200, so
    // the edit reported success while the old limit stayed in force. An
    // emptied field now sends an explicit clear sentinel, but only when the
    // badge had a value there (an untouched empty field stays omitted, so
    // the audit trail does not log limits the operator never touched).
    // Expiry "" → the server nulls it; cap `null` → the schema now accepts
    // it (Fix 33 D1) and the update line writes it through. The "had a
    // value" decision comes from the edit-start snapshot (see above), never
    // from the live `badges` array.
    const snapshot = editSnapshotRef.current;
    const maxUses = editForm.maxUses
      ? parseInt(editForm.maxUses, 10)
      : (snapshot?.hadMaxUses ? null : undefined);
    const expiresAt = editForm.expiresAt
      ? toUtcIso(editForm.expiresAt)
      : (snapshot?.hadExpiresAt ? "" : undefined);
    try {
      const res = await apiFetch(`/api/badges/${encodeURIComponent(editingCode)}`, "PUT", {
        ownerName: editForm.ownerName.trim(),
        type: editForm.type.trim(),
        wilaya: editForm.wilaya.trim(),
        maxUses,
        expiresAt,
      });
      if (res.ok) {
        setEditingCode(null);
        await loadAll();
        setMsg(isArabic ? "✓ تم تحديث البادج." : "✓ Badge mis à jour.");
      } else if (!onAuthError(res)) {
        setMsg(isArabic ? "فشل التحديث" : "Échec de la mise à jour");
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  // ARC-L23: stored values are UTC ISO (new writes) — Date parses them
  // unambiguously; legacy bare values fall back to local interpretation.
  const isExpired = (b: Badge) => {
    if (!b.expiresAt) return false;
    const t = new Date(b.expiresAt).getTime();
    return Number.isFinite(t) && t <= Date.now();
  };

  const capReached = (b: Badge) =>
    typeof b.maxUses === "number" && b.maxUses > 0 && Number(b.usedCount || 0) >= b.maxUses;

  return (
    <div className="space-y-5 w-full animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <BadgeCheck className="h-4 w-4 text-amber-400" />
          <h3 className="font-extrabold text-sm text-slate-200">
            {isArabic ? "إدارة رموز الاعتماد (Badge Codes)" : "Gestion des codes Badge"}
          </h3>
          <Button variant="secondary" type="button"
            onClick={loadAll}
            disabled={loading}
            className="p-1.5 bg-black/40 hover:bg-zinc-800 text-gray-400 hover:text-white rounded-lg border border-white/5 transition-colors cursor-pointer"
            title="Refresh" aria-label="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
        <span className="text-[10px] text-gray-400 font-mono">{badges.length} badges</span>
      </div>

      {/* Analytics cards */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: isArabic ? "الإجمالي" : "Total", value: analytics.total, icon: <BadgeCheck className="h-4 w-4" />, cls: "text-slate-300" },
            { label: isArabic ? "نشط" : "Actifs", value: analytics.active, icon: <ToggleRight className="h-4 w-4" />, cls: "text-emerald-400" },
            { label: isArabic ? "معطّل" : "Inactifs", value: analytics.inactive, icon: <Ban className="h-4 w-4" />, cls: "text-red-400" },
            { label: isArabic ? "منتهي" : "Expirés", value: analytics.expired, icon: <TimerOff className="h-4 w-4" />, cls: "text-amber-400" },
            { label: isArabic ? "بلغ السقف" : "Cap atteint", value: analytics.capReached, icon: <Gauge className="h-4 w-4" />, cls: "text-orange-400" },
            { label: isArabic ? "مرات الاستخدام" : "Utilisations", value: analytics.totalUsage, icon: <Activity className="h-4 w-4" />, cls: "text-sky-400" },
          ].map((card) => (
            <Card key={card.label} className="bg-zinc-950/40 border border-white/5 p-3.5 rounded-xl space-y-1.5">
              <div className={`flex items-center gap-1.5 text-[10px] text-gray-400`}>
                {card.icon}
                <span className="font-bold uppercase">{card.label}</span>
              </div>
              <p className={`text-xl font-black ${card.cls}`}>{card.value}</p>
            </Card>
          ))}
        </div>
      )}

      {/* Create form */}
      <form onSubmit={handleCreate} className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Plus className="h-4 w-4 text-emerald-400" />
          <h4 className="font-extrabold text-xs text-slate-200 uppercase">
            {isArabic ? "إنشاء بادج جديد" : "Nouveau badge"}
          </h4>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input label={isArabic ? "الرمز (مثال VOL-001)" : "Code (ex: VOL-001)"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.code}
            onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
            placeholder={isArabic ? "الرمز (مثال VOL-001)" : "Code (ex: VOL-001)"}
            required
            className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={isArabic ? "اسم الحامل" : "Nom du titulaire"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.ownerName}
            onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))}
            placeholder={isArabic ? "اسم الحامل" : "Nom du titulaire"}
            required
            className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-emerald-500/40"
          />
          <Select label="" aria-label={isArabic ? "متطوع" : "Volontaire"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.type}
            onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
            className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-300 font-bold focus:ring-1 focus:ring-emerald-500/40 focus:outline-none cursor-pointer"
          >
            <option value="volunteer">{isArabic ? "متطوع" : "Volontaire"}</option>
            <option value="official">{isArabic ? "رسمي" : "Officiel"}</option>
          </Select>
          <Input label={isArabic ? "الولاية المقيدة" : "Wilaya"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.wilaya}
            onChange={(e) => setForm((f) => ({ ...f, wilaya: e.target.value }))}
            placeholder={isArabic ? "الولاية المقيدة" : "Wilaya"}
            required
            className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={isArabic ? "هاتف (اختياري)" : "Téléphone (optionnel)"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.phone}
            onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            placeholder={isArabic ? "هاتف (اختياري)" : "Téléphone (optionnel)"}
            className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={isArabic ? "سقف الاستخدام" : "Cap d'utilisation"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.maxUses}
            onChange={(e) => setForm((f) => ({ ...f, maxUses: e.target.value }))}
            type="number"
            min="1"
            placeholder={isArabic ? "سقف الاستخدام" : "Cap d'utilisation"}
            className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={"Expiration"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.expiresAt}
            onChange={(e) => setForm((f) => ({ ...f, expiresAt: e.target.value }))}
            type="datetime-local"
            placeholder="Expiration"
            className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-emerald-500/40"
          />
          <Button variant="secondary"
            type="submit"
            disabled={busy}
            className="px-3 py-2 bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-400 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all"
          >
            <Plus className="h-4 w-4" />
            <span>{isArabic ? "إنشاء" : "Créer"}</span>
          </Button>
        </div>
      </form>

      {msg && <p className="text-xs text-slate-400 bg-white/5 border border-white/10 px-3 py-2 rounded-lg">{msg}</p>}
      {loadError && <p role="alert" className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 px-3 py-2 rounded-lg">{loadError}</p>}

      {/* Badge list */}
      <Card className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-amber-400" />
          <h4 className="font-extrabold text-xs text-slate-200 uppercase">
            {isArabic ? "البادجات المسجلة" : "Badges enregistrés"}
          </h4>
        </div>

        {badges.length === 0 && !loading && !loadError ? (
          <p className="text-xs text-gray-400 text-center py-6">
            {isArabic ? "لا توجد بادجات بعد." : "Aucun badge enregistré."}
          </p>
        ) : (
          <div className="space-y-2">
            {badges.map((badge) => {
              const expired = isExpired(badge);
              const capped = capReached(badge);
              const active = badge.isActive === true && !expired && !capped;
              return (
                <Card key={badge.code} className="bg-black/40 border border-white/5 rounded-xl px-3.5 py-3 space-y-2.5">
                  {editingCode === badge.code ? (
                    <form onSubmit={handleSaveEdit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                      <Input label={isArabic ? "اسم الحامل" : "Nom"} wrapperClassName="min-w-0 [&>label]:sr-only"
                        value={editForm.ownerName}
                        onChange={(e) => setEditForm((f) => ({ ...f, ownerName: e.target.value }))}
                        placeholder={isArabic ? "اسم الحامل" : "Nom"}
                        className="bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-amber-500/40"
                      />
                      <Select label="" aria-label={isArabic ? "متطوع" : "Volontaire"} wrapperClassName="min-w-0 [&>label]:sr-only"
                        value={editForm.type}
                        onChange={(e) => setEditForm((f) => ({ ...f, type: e.target.value }))}
                        className="bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 font-bold focus:ring-1 focus:ring-amber-500/40 focus:outline-none cursor-pointer"
                      >
                        <option value="volunteer">{isArabic ? "متطوع" : "Volontaire"}</option>
                        <option value="official">{isArabic ? "رسمي" : "Officiel"}</option>
                      </Select>
                      <Input label={isArabic ? "الولاية" : "Wilaya"} wrapperClassName="min-w-0 [&>label]:sr-only"
                        value={editForm.wilaya}
                        onChange={(e) => setEditForm((f) => ({ ...f, wilaya: e.target.value }))}
                        placeholder={isArabic ? "الولاية" : "Wilaya"}
                        className="bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-amber-500/40"
                      />
                      <Input label={isArabic ? "سقف الاستخدام" : "Cap"} wrapperClassName="min-w-0 [&>label]:sr-only"
                        value={editForm.maxUses}
                        onChange={(e) => setEditForm((f) => ({ ...f, maxUses: e.target.value }))}
                        type="number"
                        min="1"
                        placeholder={isArabic ? "سقف الاستخدام" : "Cap"}
                        className="bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-amber-500/40"
                      />
                      <Input label="Expiration" wrapperClassName="min-w-0 [&>label]:sr-only"
                        value={editForm.expiresAt}
                        onChange={(e) => setEditForm((f) => ({ ...f, expiresAt: e.target.value }))}
                        type="datetime-local"
                        className="bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:ring-1 focus:ring-amber-500/40"
                      />
                      <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-5">
                        <Button variant="secondary" type="submit" disabled={busy} className="px-3 py-1.5 bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-400 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer">
                          <Save className="h-3 w-3" /> {isArabic ? "حفظ" : "Sauver"}
                        </Button>
                        <Button variant="secondary" type="button" onClick={() => setEditingCode(null)} className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-gray-400 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer">
                          <X className="h-3 w-3" /> {isArabic ? "إلغاء" : "Annuler"}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge className="font-mono text-[10px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded">{badge.code}</Badge>
                            <span className="text-xs font-bold text-slate-100">{badge.ownerName || "—"}</span>
                            <Badge className="text-[9px] px-2 py-0.5 rounded font-bold uppercase bg-sky-500/10 text-sky-400">{badge.type}</Badge>
                            <Badge className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${
                              active ? "bg-emerald-500/10 text-emerald-400" : "bg-red-500/10 text-red-400"
                            }`}>
                              {isArabic ? (active ? "نشط" : "غير نشط") : (active ? "Actif" : "Inactif")}
                            </Badge>
                            {expired && <Badge className="text-[9px] px-2 py-0.5 rounded font-bold uppercase bg-amber-500/10 text-amber-400">{isArabic ? "منتهي" : "Expiré"}</Badge>}
                            {capped && <Badge className="text-[9px] px-2 py-0.5 rounded font-bold uppercase bg-orange-500/10 text-orange-400">{isArabic ? "سقف مُستنفد" : "Cap épuisé"}</Badge>}
                          </div>
                          <p className="text-[10px] text-gray-400 mt-1 font-mono truncate">
                            {badge.wilaya} · {isArabic ? "استخدام" : "Usage"}: {badge.usedCount || 0}{badge.maxUses ? `/${badge.maxUses}` : ""}
                            {badge.expiresAt ? ` · ${new Date(badge.expiresAt).toLocaleString()}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button variant="secondary" type="button"
                            onClick={() => startEdit(badge)}
                            disabled={busy}
                            className="p-1.5 text-gray-400 hover:text-amber-400 hover:bg-amber-950/20 rounded-lg cursor-pointer transition-colors"
                            title={isArabic ? "تعديل" : "Modifier"}
                          >
                            <Save className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="secondary" type="button"
                            onClick={() => handleToggle(badge)}
                            disabled={busy}
                            className="p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-emerald-950/20 rounded-lg cursor-pointer transition-colors"
                            title={isArabic ? "تفعيل / تعطيل" : "Activer / Désactiver"}
                          >
                            {badge.isActive === true ? <ToggleRight className="h-3.5 w-3.5 text-emerald-400" /> : <ToggleLeft className="h-3.5 w-3.5" />}
                          </Button>
                          <Button variant="secondary" type="button"
                            onClick={() => setConfirmDelete(badge)}
                            disabled={busy}
                            className="p-1.5 text-gray-400 hover:text-red-400 hover:bg-red-950/20 rounded-lg cursor-pointer transition-colors"
                            title={isArabic ? "حذف" : "Supprimer"}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      {!active && (
                        <p className="text-[10px] text-gray-400 flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3" />
                          {isArabic
                            ? (expired ? "انتهت صلاحية هذا البادج — لن يُقبل أي بلاغ جديد به."
                              : capped ? "استُنفد سقف الاستخدام — لن يُقبل أي بلاغ جديد به."
                              : "هذا البادج معطّل — لن يُقبل أي بلاغ جديد به.")
                            : (expired ? "Ce badge est expiré — aucun nouveau signalement ne sera accepté."
                              : capped ? "Le cap d'utilisation est épuisé — aucun nouveau signalement ne sera accepté."
                              : "Ce badge est désactivé — aucun nouveau signalement ne sera accepté.")}
                        </p>
                      )}
                    </>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </Card>

      {/* Analytics details */}
      {analytics && (analytics.topUsed.length > 0 || Object.keys(analytics.byWilaya).length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {analytics.topUsed.length > 0 && (
            <Card className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 space-y-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-sky-400" />
                <h4 className="font-extrabold text-xs text-slate-200 uppercase">
                  {isArabic ? "الأكثر استخداماً" : "Badges les plus utilisés"}
                </h4>
              </div>
              {analytics.topUsed.map((t, i) => (
                <div key={t.code} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-slate-300">{i + 1}. {t.code} <span className="text-gray-400">({t.ownerName || "—"})</span></span>
                  <span className="font-mono text-sky-400 font-bold">{t.usedCount}{t.maxUses ? `/${t.maxUses}` : ""}</span>
                </div>
              ))}
            </Card>
          )}
          <Card className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 space-y-2">
            <div className="flex items-center gap-2">
              <BadgeCheck className="h-4 w-4 text-purple-400" />
              <h4 className="font-extrabold text-xs text-slate-200 uppercase">
                {isArabic ? "حسب الولاية" : "Par wilaya"}
              </h4>
            </div>
            {Object.entries(analytics.byWilaya).length === 0 ? (
              <p className="text-xs text-gray-400">{isArabic ? "لا بيانات." : "Aucune donnée."}</p>
            ) : (
              Object.entries(analytics.byWilaya).map(([w, n]) => (
                <div key={w} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-300 truncate">{w}</span>
                  <span className="font-mono text-purple-400 font-bold">{n}</span>
                </div>
              ))
            )}
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete !== null}
        title={isArabic ? "تأكيد الحذف" : "Confirmation"}
        message={confirmDelete
          ? (isArabic ? `حذف البادج "${confirmDelete.code}" نهائياً؟` : `Supprimer le badge "${confirmDelete.code}" ?`)
          : ""}
        confirmLabel={isArabic ? "حذف نهائياً" : "Supprimer"}
        danger
        onConfirm={() => {
          const badge = confirmDelete;
          setConfirmDelete(null);
          if (badge) handleDelete(badge);
        }}
        onCancel={() => setConfirmDelete(null)}
        lang={lang}
      />
    </div>
  );
}
