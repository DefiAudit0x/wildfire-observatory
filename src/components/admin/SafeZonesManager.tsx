import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Select } from "../ui/Input";
import { useState, useEffect, useCallback, useRef } from "react";
import { MapPin, Plus, Trash2, RefreshCw, ShieldCheck, AlertTriangle, Save, Search } from "lucide-react";
import { Language } from "../../types";
import { apiFetch } from "../../utils/adminApi"; // ARC-L21: one shared admin/staff fetch helper
import { useLiveEvents } from "../../utils/live";
import ConfirmDialog from "../ui/ManagementConfirmDialog";
import { ToastStackAdapter as ToastStack } from "../ui/Toast";
import { ADMIN_CONNECTION_ERROR } from "./adminStrings";
import { useToasts } from "../ui/Toast";

interface SafeZoneItem {
  id: string;
  nameAr: string;
  nameFr: string;
  lat: number;
  lng: number;
  capacity: number;
  hasMedical: boolean;
  isActive?: boolean;
}

interface SafeZonesManagerProps {
  lang: Language;
  onAuthError: (res: Response) => boolean;
}

export default function SafeZonesManager({ lang, onAuthError }: SafeZonesManagerProps) {
  const isArabic = lang === "ar";
  const [zones, setZones] = useState<SafeZoneItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({
    nameAr: "",
    nameFr: "",
    lat: "",
    lng: "",
    capacity: "1000",
    hasMedical: false,
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busyZoneIds, setBusyZoneIds] = useState<Set<string>>(new Set());
  const { toasts, push } = useToasts();

  // Fix 26 review (Minor m1 — ARC-M27): onAuthError is an inline prop
  // recreated on every parent render, so its identity in the fetchZones
  // dependency array re-ran the mount effect on EVERY keystroke typed
  // anywhere in the admin panel. The latest callback lives in a ref (the
  // BadgeManager pattern); the effect fires on mount only.
  const onAuthErrorRef = useRef(onAuthError);
  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
  });

  // Fix 26b: sequence counter for fetchZones (see below).
  const fetchSeqRef = useRef(0);

  // Fix 26 (SZM-1): the manager loads from the admin endpoint, which
  // returns inactive records too — the public GET hides them by design,
  // so the "inactive" filter and the reactivation toggle were dead code
  // until now. apiFetch adds the 15 s timeout and routes a non-OK
  // response through onAuthError, so an expired admin session surfaces
  // through the panel's session flow instead of silently keeping a stale
  // list (the old fetchZones ignored non-OK responses entirely).
  const fetchZones = useCallback(async () => {
    // Fix 26b (watch Major 4666538050): sequence guard — the mount effect
    // and the safezones:changed subscription can both start a GET, so an
    // older response landing last overwrote the newer list and cleared
    // `loading` while the newer request was still in flight (the same
    // defect class Fix 24 fixed in CentralCommand with seq refs; Fix 26's
    // own loadZones in SafeEvacuation already has the guard).
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch("/api/safezones/admin", "GET");
      if (seq !== fetchSeqRef.current) return;
      if (res.ok) {
        const data = await res.json();
        // Fix 26c (watch Minor 4666879313): the check must ALSO run after
        // the parse. If the older response's body streams slowly, a newer
        // request can start and complete during the older json() await —
        // then the older body overwrote the newer list. (The sibling
        // loadZones in SafeEvacuation already checks after res.json(); this
        // was the one place that didn't.)
        if (seq !== fetchSeqRef.current) return;
        if (Array.isArray(data)) setZones(data);
        else setLoadError(isArabic ? "تعذر تحميل المراكز" : "Impossible de charger les centres");
      } else {
        if (!onAuthErrorRef.current(res)) setLoadError(isArabic ? "تعذر تحميل المراكز" : "Impossible de charger les centres");
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.error("Failed to load safe zones", err);
      setLoadError(isArabic ? "تعذر تحميل المراكز" : "Impossible de charger les centres");
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchZones();
  }, [fetchZones]);

  // Fix 26 (SZM-1, D5): a second admin's toggle/delete shows up without
  // a manual refresh — the same 4-line pattern as the citizen page.
  useLiveEvents((event) => {
    if (event.type === "safezones:changed") fetchZones();
  });

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const parseCoordinate = (value: string) => {
      const text = value.trim();
      return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ? Number(text) : NaN;
    };
    const lat = parseCoordinate(form.lat);
    const lng = parseCoordinate(form.lng);
    const capacity = parseInt(form.capacity, 10);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !form.nameAr.trim() || !form.nameFr.trim() || isNaN(capacity) || capacity <= 0) {
      setMsg(isArabic ? "تحقق من تعبئة جميع الحقول بقيم صحيحة." : "Vérifiez que tous les champs sont valides.");
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiFetch("/api/safezones", "POST", {
        nameAr: form.nameAr.trim(),
        nameFr: form.nameFr.trim(),
        lat,
        lng,
        capacity,
        hasMedical: form.hasMedical,
        isActive: true,
      });
      if (res.ok) {
        setForm({ nameAr: "", nameFr: "", lat: "", lng: "", capacity: "1000", hasMedical: false });
        fetchZones();
        push(isArabic ? "تمت إضافة المركز الآمن بنجاح" : "Centre sécurisé ajouté");
      } else if (!onAuthError(res)) {
        setMsg(isArabic ? "فشل إضافة المركز." : "Échec de l'ajout.");
      }
    } catch (err) {
      console.error(err);
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (zone: SafeZoneItem) => {
    // ARC-L18: double-click guard — two PUTs raced the same flip.
    if (busyZoneIds.has(zone.id)) return;
    setBusyZoneIds((prev) => new Set(prev).add(zone.id));
    try {
      const res = await apiFetch(`/api/safezones/${zone.id}`, "PUT", {
        isActive: !zone.isActive,
      });
      if (res.ok) fetchZones();
      else if (!onAuthError(res)) {
        // ARC-L18: non-401 failures used to be silent.
        push(isArabic ? "فشل تحديث المركز الآمن" : "Échec de la mise à jour du centre", "error");
      }
    } catch {
      push(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr, "error");
    } finally {
      setBusyZoneIds((prev) => {
        const next = new Set(prev);
        next.delete(zone.id);
        return next;
      });
    }
  };

  const handleDeleteZone = async (id: string) => {
    // ARC-L18: double-click guard — two DELETEs raced the same id.
    if (busyZoneIds.has(id)) return;
    setBusyZoneIds((prev) => new Set(prev).add(id));
    try {
      const res = await apiFetch(`/api/safezones/${id}`, "DELETE");
      if (res.ok) {
        fetchZones();
        push(isArabic ? "تم حذف المركز الآمن" : "Centre sécurisé supprimé");
      } else if (!onAuthError(res)) {
        push(isArabic ? "فشل حذف المركز الآمن" : "Échec de la suppression du centre", "error");
      }
    } catch {
      push(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr, "error");
    } finally {
      setBusyZoneIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const filteredZones = zones.filter((z) => {
    const matchesSearch =
      !searchQuery.trim() ||
      z.nameAr.toLowerCase().includes(searchQuery.toLowerCase()) ||
      z.nameFr.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "active" && z.isActive !== false) ||
      (statusFilter === "inactive" && z.isActive === false);
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-4">
      {loadError && <p role="alert" className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 px-3 py-2 rounded-lg">{loadError}</p>}
      {/* Add Zone Form */}
      <form onSubmit={handleAddZone} className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 shadow-lg space-y-3">
        <h3 className="font-extrabold text-sm text-slate-200 flex items-center gap-2">
          <Plus className="h-4 w-4 text-emerald-400" />
          {isArabic ? "إضافة مركز آمن جديد" : "Ajouter un centre sécurisé"}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input label={isArabic ? "الاسم بالعربية *" : "Nom (arabe) *"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.nameAr}
            onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
            placeholder={isArabic ? "الاسم بالعربية *" : "Nom (arabe) *"}
            className="bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={isArabic ? "الاسم بالفرنسية *" : "Nom (français) *"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.nameFr}
            onChange={(e) => setForm({ ...form, nameFr: e.target.value })}
            placeholder={isArabic ? "الاسم بالفرنسية *" : "Nom (français) *"}
            dir="ltr"
            className="bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={"Latitude * (ex: 36.5058)"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.lat}
            onChange={(e) => setForm({ ...form, lat: e.target.value })}
            placeholder="Latitude * (ex: 36.5058)"
            dir="ltr"
            className="bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={"Longitude * (ex: 2.8266)"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.lng}
            onChange={(e) => setForm({ ...form, lng: e.target.value })}
            placeholder="Longitude * (ex: 2.8266)"
            dir="ltr"
            className="bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
          />
          <Input label={isArabic ? "الاستيعاب (شخص)" : "Capacité (pers)"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={form.capacity}
            onChange={(e) => setForm({ ...form, capacity: e.target.value })}
            type="number"
            min="1"
            placeholder={isArabic ? "الاستيعاب (شخص)" : "Capacité (pers)"}
            dir="ltr"
            className="bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
          />
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.hasMedical}
              onChange={(e) => setForm({ ...form, hasMedical: e.target.checked })}
              className="accent-emerald-500"
            />
            {isArabic ? "يوجد نقطة طبية" : "Point médical disponible"}
          </label>
        </div>
        {msg && (
          <p className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" />
            {msg}
          </p>
        )}
        <Button variant="secondary"
          type="submit"
          disabled={saving}
          className="px-4 py-2 bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/20 text-emerald-400 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? (isArabic ? "جارٍ الحفظ..." : "Enregistrement...") : (isArabic ? "حفظ المركز" : "Enregistrer")}
        </Button>
      </form>

      {/* Zones List */}
      <Card className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 shadow-lg space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold text-sm text-slate-200 flex items-center gap-2">
            <MapPin className="h-4 w-4 text-sky-400" />
            {isArabic ? "المراكز الآمنة المسجلة" : "Centres sécurisés enregistrés"}
          </h3>
          <Button variant="secondary" type="button"
            aria-label={isArabic ? "تحديث" : "Rafraîchir"}
            onClick={fetchZones}
            disabled={loading}
            className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg text-slate-300 cursor-pointer transition-all"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
            <Input label={isArabic ? "ابحث عن مركز بالاسم..." : "Rechercher un centre..."} wrapperClassName="min-w-0 [&>label]:sr-only"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isArabic ? "ابحث عن مركز بالاسم..." : "Rechercher un centre..."}
              className="w-full bg-black/50 border border-white/10 rounded-lg py-2 pl-9 pr-3 text-xs text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-sky-500/40"
            />
          </div>
          <Select label="" aria-label={isArabic ? "كل الحالات" : "Tous"} wrapperClassName="min-w-0 [&>label]:sr-only"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "inactive")}
            className="bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-300 font-bold focus:ring-1 focus:ring-sky-500/40 focus:outline-none cursor-pointer"
          >
            <option value="all">{isArabic ? "كل الحالات" : "Tous"}</option>
            <option value="active">{isArabic ? "نشط" : "Actif"}</option>
            <option value="inactive">{isArabic ? "معطل" : "Inactif"}</option>
          </Select>
        </div>

        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          {filteredZones.length === 0 && !loadError ? (
            <div className="text-center py-8 text-xs text-gray-400">
              {isArabic ? "لا توجد مراكز مطابقة." : "Aucun centre correspondant."}
            </div>
          ) : filteredZones.length > 0 ? filteredZones.map((z) => (
              <Card key={z.id} className={`bg-black/40 border rounded-lg p-3 flex items-center justify-between gap-3 ${z.isActive === false ? "border-white/5" : "border-emerald-500/20"}`}>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-bold text-slate-200 truncate flex items-center gap-1.5">
                    {z.hasMedical && <ShieldCheck className="h-3 w-3 text-emerald-400 shrink-0" />}
                    {isArabic ? z.nameAr : z.nameFr}
                  </p>
                  <p className="text-[10px] text-gray-400 font-mono">
                    {z.lat.toFixed(4)}, {z.lng.toFixed(4)} • {z.capacity.toLocaleString()} pers
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button variant="secondary" type="button"
                    onClick={() => handleToggleActive(z)}
                    disabled={busyZoneIds.has(z.id)}
                    className={`px-2 py-1 rounded text-[10px] font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                      z.isActive === false
                        ? "bg-zinc-900 text-gray-400 border-white/10"
                        : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                    }`}
                  >
                    {z.isActive === false ? (isArabic ? "مُعطّل" : "Inactif") : (isArabic ? "نشط" : "Actif")}
                  </Button>
                  <Button variant="secondary" type="button"
                    onClick={() => setConfirmDelete(z.id)}
                    className="p-1.5 bg-zinc-900 hover:bg-red-600/25 border border-white/10 text-gray-400 hover:text-red-400 rounded transition-all cursor-pointer"
                    title={isArabic ? "حذف المركز" : "Supprimer le centre"}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </Card>
            )) : null}
        </div>
      </Card>
      <ConfirmDialog
        open={confirmDelete !== null}
        title={isArabic ? "تأكيد الحذف" : "Confirmation"}
        message={isArabic ? "هل أنت متأكد من حذف هذا المركز الآمن نهائياً؟" : "Supprimer ce centre définitivement ?"}
        confirmLabel={isArabic ? "حذف نهائياً" : "Supprimer"}
        danger
        onConfirm={() => {
          const id = confirmDelete;
          setConfirmDelete(null);
          if (id) handleDeleteZone(id);
        }}
        onCancel={() => setConfirmDelete(null)}
        lang={lang}
      />
      <ToastStack toasts={toasts} />
    </div>
  );
}
