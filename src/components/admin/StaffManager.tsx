import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Select } from "../ui/Input";
import { useState, useEffect, useCallback } from "react";
import { Lock, ShieldCheck, Users, Landmark, Plus, Trash2, RefreshCw, KeyRound, AlertTriangle, LogOut, Eye, EyeOff, Unlock } from "lucide-react";
import { Language } from "../../types";
import { useStaffSession } from "../../hooks/useAuth";
import { apiFetch, isSessionExpiry } from "../../utils/adminApi"; // ARC-L21/M33: shared helper + one session truth
import ConfirmDialog from "../ui/ManagementConfirmDialog";
import { ADMIN_CONNECTION_ERROR } from "./adminStrings";

interface ConfirmState {
  title: string;
  message: string;
  onConfirm: () => void;
}

interface Unit {
  id: string;
  code: string;
  nameAr: string;
  nameFr: string;
  wilaya: string;
}

interface StaffUser {
  agentId: string;
  name: string;
  role: "superadmin" | "commander" | "agent";
  unitId: string;
  isActive: boolean;
  createdAt?: string;
}

interface StaffManagerProps {
  lang: Language;
}

// ARC-M33: the shared StaffSession type carries role: string | null (session
// claims nothing until a probe succeeds) — accept that here.
function roleLabel(role: string | null, isArabic: boolean): string {
  const map: Record<string, string> = {
    superadmin: isArabic ? "مشرف عام" : "Super Admin",
    commander: isArabic ? "قائد وحدة" : "Chef d'unité",
    agent: isArabic ? "فعال / مناوب" : "Agent",
    admin: isArabic ? "إداري" : "Admin",
  };
  return (role && map[role]) || role || "";
}

export default function StaffManager({ lang }: StaffManagerProps) {
  const isArabic = lang === "ar";
  // ARC-M33: the private session copy is gone — this surface reads the SAME
  // shared session poll the App and RosterBoard use, so there is one truth
  // instead of two that can disagree while the other one claims the opposite.
  const { session: staffSession, refetch: refetchSession, loading: sessionLoading } = useStaffSession();

  const [agentId, setAgentId] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [units, setUnits] = useState<Unit[]>([]);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [unitForm, setUnitForm] = useState({ code: "", nameAr: "", nameFr: "", wilaya: "" });
  const [userForm, setUserForm] = useState({ agentId: "", name: "", role: "agent", unitId: "", password: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const fetchUnits = useCallback(async (): Promise<boolean> => {
    try {
      const res = await apiFetch("/api/units", "GET");
      if (res.ok) {
        const data = await res.json();
        setUnits(Array.isArray(data.units) ? data.units : []);
        return true;
      }
      return false;
    } catch (err) {
      console.error("Failed to load units", err);
      return false;
    }
  }, []);

  const fetchUsers = useCallback(async (): Promise<boolean> => {
    try {
      const res = await apiFetch("/api/users", "GET");
      if (res.ok) {
        const data = await res.json();
        setUsers(Array.isArray(data.users) ? data.users : []);
        return true;
      }
      return false;
    } catch (err) {
      console.error("Failed to load users", err);
      return false;
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    const results = await Promise.all([fetchUnits(), fetchUsers()]);
    if (results.some((ok) => !ok)) {
      setLoadError(isArabic ? "تعذر تحميل بيانات الإدارة" : "Impossible de charger les données de gestion");
    }
    setLoaded(true);
  }, [fetchUnits, fetchUsers, isArabic]);

  useEffect(() => {
    if (staffSession.authenticated) {
      loadAll();
    } else {
      setLoaded(false);
      setUsers([]);
      setUnits([]);
      setLoadError(null);
    }
  }, [staffSession.authenticated, loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!agentId.trim() || !password) {
      setError(isArabic ? "أدخل معرف الوكيل وكلمة المرور." : "Entrez l'identifiant et le mot de passe.");
      return;
    }
    setLoginLoading(true);
    setMsg(null);
    try {
      // W-M10: login rides the shared 15s ceiling — a hung link used to pin
      // the submit spinner indefinitely.
      const res = await apiFetch("/api/auth/login", "POST", { agentId: agentId.trim(), password });
      const data = await res.json();
      if (res.ok && data.success) {
        setAgentId("");
        setPassword("");
        await refetchSession();
      } else {
        setError(isArabic ? "بيانات الدخول غير صحيحة أو الحساب موقوف." : "Identifiants invalides ou compte désactivé.");
      }
    } catch {
      setError(isArabic ? "تعذر الاتصال بالخادم." : "Erreur de connexion au serveur.");
    } finally {
      setLoginLoading(false);
    }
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
  };

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch("/api/units", "POST", {
        code: unitForm.code.trim(),
        nameAr: unitForm.nameAr.trim(),
        nameFr: unitForm.nameFr.trim(),
        wilaya: unitForm.wilaya.trim(),
      });
      const data = await res.json();
      if (res.ok || res.status === 201) {
        setUnitForm({ code: "", nameAr: "", nameFr: "", wilaya: "" });
        await fetchUnits();
        setMsg(isArabic ? "✓ تمت إضافة الوحدة." : "✓ Unité ajoutée.");
      } else {
        if (isSessionExpiry(res)) void refetchSession();
        setMsg(isArabic ? (data.error || "فشل الإضافة") : (data.error || "Échec de l'ajout"));
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUnit = async (unit: Unit) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/units/${unit.id}`, "DELETE");
      if (res.ok) {
        await Promise.all([fetchUnits(), fetchUsers()]);
        setMsg(isArabic ? "✓ تم حذف الوحدة." : "✓ Unité supprimée.");
      } else {
        if (isSessionExpiry(res)) void refetchSession();
        const data = await res.json().catch(() => ({}));
        setMsg(isArabic ? (data.error || "فشل الحذف") : (data.error || "Échec de la suppression"));
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch("/api/users", "POST", {
        agentId: userForm.agentId.trim(),
        name: userForm.name.trim(),
        role: userForm.role,
        unitId: userForm.unitId,
        password: userForm.password,
      });
      const data = await res.json();
      if (res.ok || res.status === 201) {
        setUserForm({ agentId: "", name: "", role: "agent", unitId: "", password: "" });
        await fetchUsers();
        setMsg(isArabic ? "✓ تم إنشاء الحساب." : "✓ Compte créé.");
      } else {
        if (isSessionExpiry(res)) void refetchSession();
        setMsg(isArabic ? (data.error || "فشل الإنشاء") : (data.error || "Échec de la création"));
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUser = async (user: StaffUser) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/users/${user.agentId}`, "PUT", { isActive: !user.isActive });
      if (res.ok) {
        await fetchUsers();
      } else {
        if (isSessionExpiry(res)) void refetchSession();
        const data = await res.json().catch(() => ({}));
        setMsg(isArabic ? (data.error || "فشل التحديث") : (data.error || "Échec de la mise à jour"));
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = async (user: StaffUser) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/users/${user.agentId}`, "DELETE");
      if (res.ok) {
        await fetchUsers();
        setMsg(isArabic ? "✓ تم حذف الحساب." : "✓ Compte supprimé.");
      } else {
        if (isSessionExpiry(res)) void refetchSession();
        const data = await res.json().catch(() => ({}));
        setMsg(isArabic ? (data.error || "فشل الحذف") : (data.error || "Échec de la suppression"));
      }
    } catch {
      setMsg(isArabic ? ADMIN_CONNECTION_ERROR.ar : ADMIN_CONNECTION_ERROR.fr);
    } finally {
      setBusy(false);
    }
  };

  if (sessionLoading) {
    return (
      <div className="text-center py-12">
        <RefreshCw className="h-6 w-6 animate-spin mx-auto text-slate-400" />
        <p className="text-xs text-gray-400 mt-3">{isArabic ? "جارٍ التحقق من الجلسة..." : "Vérification de la session..."}</p>
      </div>
    );
  }

  if (!staffSession.authenticated) {
    return (
      <div id="staff-login-card" className="max-w-md mx-auto my-8 bg-zinc-950/80 border border-white/5 rounded-2xl p-8 shadow-[0_10px_50px_rgba(0,0,0,0.8)] text-center space-y-6">
        <div className="mx-auto w-16 h-16 bg-sky-600/10 border border-sky-500/20 rounded-2xl flex items-center justify-center text-sky-400">
          <ShieldCheck className="h-8 w-8" />
        </div>
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-100">
            {isArabic ? "دخول الكادر والوحدات" : "Accès Personnel & Unités"}
          </h2>
          <p className="text-xs text-gray-400 mt-1.5 leading-normal">
            {isArabic
              ? "دخول خاص بأفراد الحماية المدنية (الوكلاء والقادة). المدير العام يدخل من لوحة التحكم الأمنية الرئيسية."
              : "Accès réservé au personnel de la protection civile (agents et chefs d'unité)."}
          </p>
        </div>

        <form onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); void handleLogin(event); } }} onSubmit={handleLogin} className="space-y-4">
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input label={isArabic ? "معرف الوكيل (agentId)" : "Identifiant Agent"} wrapperClassName="min-w-0 [&>label]:sr-only"
              type="text"
              placeholder={isArabic ? "معرف الوكيل (agentId)" : "Identifiant Agent"}
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              autoCapitalize="none"
              className="w-full bg-black/50 border border-white/10 rounded-xl py-3 pl-11 pr-4 text-sm text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-sky-600 transition-all font-mono text-center"
            />
          </div>
          <div className="relative">
            <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input label={isArabic ? "كلمة المرور" : "Mot de passe"} wrapperClassName="min-w-0 [&>label]:sr-only"
              type={showPw ? "text" : "password"}
              placeholder={isArabic ? "كلمة المرور" : "Mot de passe"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-black/50 border border-white/10 rounded-xl py-3 pl-11 pr-11 text-sm text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-600 transition-all font-mono text-center"
            />
            <Button variant="secondary" aria-label={isArabic ? "كلمة المرور" : "Mot de passe"}
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-300 cursor-pointer"
              tabIndex={-1}
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>

          {error && (
            <p className="text-xs font-bold text-red-400 flex items-center gap-1.5 justify-center bg-red-500/5 py-2 rounded-lg border border-red-500/10">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <Button variant="secondary"
            type="submit"
            disabled={loginLoading}
            className="w-full py-3 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-black tracking-wider uppercase shadow-lg shadow-sky-700/10 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {loginLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <><Unlock className="h-4 w-4" /> <span>{isArabic ? "دخول" : "Connexion"}</span></>}
          </Button>
        </form>
      </div>
    );
  }

  // Fix 33 (STF-1): isSuper collapsed "admin" and "superadmin" into one tier,
  // but the server draws the line one step higher for anything touching a
  // superadmin account (server/routes/users.ts: manageForbiddenReason +
  // isTrueSuperadmin). "admin" manages staff globally EXCEPT superadmin
  // accounts; only the distinct superadmin credential touches those.
  // The row predicates mirror the server matrix — keep them in sync.
  const isTrueSuper = staffSession.role === "superadmin";
  const isStaffAdmin = isTrueSuper || staffSession.role === "admin";

  const canModifyUser = (target: StaffUser): boolean => {
    if (isTrueSuper) return true;
    if (target.role === "superadmin") return false;
    if (isStaffAdmin) return true;
    return staffSession.role === "commander"
      && target.role === "agent"
      && target.unitId === staffSession.unitId;
  };
  const canDeleteUser = (target: StaffUser): boolean => {
    if (staffSession.role === "commander") return false;
    return canModifyUser(target);
  };

  return (
    <div className="space-y-5 w-full animate-fade-in">
      {/* Session header */}
      <Card className="bg-zinc-900/50 border border-white/5 p-4 rounded-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 bg-sky-600/10 border border-sky-500/20 rounded-xl flex items-center justify-center text-sky-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-black text-sm text-slate-100">{staffSession.name || staffSession.agentId}</h3>
              <Badge className="bg-sky-700 text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase">
                {roleLabel(staffSession.role, isArabic)}
              </Badge>
            </div>
            <p className="text-[11px] text-gray-400 mt-0.5">
              {staffSession.agentId && <span className="font-mono">{staffSession.agentId} · </span>}
              {isTrueSuper
                ? (isArabic ? "صلاحيات مركزية كاملة" : "Accès central complet")
                : isStaffAdmin
                  ? (isArabic ? "إدارة عامة — دون حسابات المشرف العام" : "Gestion globale — sauf comptes Super Admin")
                  : (isArabic ? "مرتبط بوحدته فقط" : "Limité à son unité")}
            </p>
          </div>
        </div>
        <Button variant="secondary" type="button"
          onClick={handleLogout}
          className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>{isArabic ? "خروج" : "Déconnexion"}</span>
        </Button>
      </Card>

      {/* Units management — superadmin only */}
      {isStaffAdmin && (
        <Card className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-amber-400" />
            <h3 className="font-extrabold text-sm text-slate-200">
              {isArabic ? "إدارة وحدات الحماية المدنية" : "Gestion des unités"}
            </h3>
          </div>

          <form onSubmit={handleAddUnit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <Input label={isArabic ? "رمز الوحدة (مثال DZ16)" : "Code (ex: DZ16)"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={unitForm.code}
              onChange={(e) => setUnitForm((f) => ({ ...f, code: e.target.value }))}
              placeholder={isArabic ? "رمز الوحدة (مثال DZ16)" : "Code (ex: DZ16)"}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-amber-500/40"
            />
            <Input label={isArabic ? "الاسم بالعربية" : "Nom en arabe"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={unitForm.nameAr}
              onChange={(e) => setUnitForm((f) => ({ ...f, nameAr: e.target.value }))}
              placeholder={isArabic ? "الاسم بالعربية" : "Nom en arabe"}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-amber-500/40"
            />
            <Input label={isArabic ? "الاسم بالفرنسية" : "Nom en français"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={unitForm.nameFr}
              onChange={(e) => setUnitForm((f) => ({ ...f, nameFr: e.target.value }))}
              placeholder={isArabic ? "الاسم بالفرنسية" : "Nom en français"}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-amber-500/40"
            />
            <Input label={isArabic ? "الولاية" : "Wilaya"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={unitForm.wilaya}
              onChange={(e) => setUnitForm((f) => ({ ...f, wilaya: e.target.value }))}
              placeholder={isArabic ? "الولاية" : "Wilaya"}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-amber-500/40"
            />
            <Button variant="secondary"
              type="submit"
              disabled={busy}
              className="px-3 py-2 bg-amber-600/15 hover:bg-amber-600/25 border border-amber-500/30 text-amber-400 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <Plus className="h-4 w-4" />
              <span>{isArabic ? "إضافة" : "Ajouter"}</span>
            </Button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {units.map((unit) => (
              <Card key={unit.id} className="bg-black/40 border border-white/5 rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge className="bg-amber-500/10 text-amber-400 font-mono text-[10px] px-2 py-0.5 rounded">{unit.code}</Badge>
                    <h4 className="font-bold text-xs text-slate-100 truncate">{unit.nameAr}</h4>
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1 truncate">{unit.nameFr} · {unit.wilaya}</p>
                </div>
                <Button variant="secondary" type="button"
                  onClick={() => setConfirmState({
                    title: isArabic ? "حذف الوحدة" : "Supprimer l'unité",
                    message: isArabic ? `حذف وحدة "${unit.nameAr}" نهائياً؟` : `Supprimer l'unité "${unit.nameFr}" ?`,
                    onConfirm: () => handleDeleteUnit(unit),
                  })}
                  disabled={busy}
                  className="p-2 bg-zinc-900 hover:bg-red-600/25 border border-white/5 text-gray-400 hover:text-red-400 rounded-lg cursor-pointer transition-colors"
                  title={isArabic ? "حذف الوحدة" : "Supprimer l'unité"}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </Card>
            ))}
            {units.length === 0 && !loadError && (
              <p className="text-xs text-gray-400 text-center py-6 col-span-full">
                {isArabic ? "لا توجد وحدات بعد." : "Aucune unité enregistrée."}
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Staff accounts — superadmin full listing; commander sees own unit */}
      <Card className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-emerald-400" />
          <h3 className="font-extrabold text-sm text-slate-200">
            {isArabic ? "حسابات الكادر" : "Comptes du personnel"}
          </h3>
          {!isStaffAdmin && <span className="text-[10px] text-gray-400">{isArabic ? "(وحدتك فقط)" : "(votre unité)"}</span>}
        </div>

        {(isStaffAdmin || staffSession.role === "commander") && (
          <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <Input label={isArabic ? "معرف الوكيل" : "Agent ID"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={userForm.agentId}
              onChange={(e) => setUserForm((f) => ({ ...f, agentId: e.target.value }))}
              placeholder={isArabic ? "معرف الوكيل" : "Agent ID"}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-gray-400 font-mono focus:ring-1 focus:ring-emerald-500/40"
            />
            <Input label={isArabic ? "الاسم الكامل" : "Nom complet"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={userForm.name}
              onChange={(e) => setUserForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={isArabic ? "الاسم الكامل" : "Nom complet"}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-gray-400 focus:ring-1 focus:ring-emerald-500/40"
            />
            <Select label="" aria-label={isArabic ? "فعال / مناوب" : "Agent"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={userForm.role}
              onChange={(e) => setUserForm((f) => ({ ...f, role: e.target.value }))}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-300 font-bold focus:ring-1 focus:ring-emerald-500/40 focus:outline-none cursor-pointer"
              disabled={!isStaffAdmin}
            >
              <option value="agent">{isArabic ? "فعال / مناوب" : "Agent"}</option>
              <option value="commander">{isArabic ? "قائد وحدة" : "Commander"}</option>
              {isTrueSuper && <option value="superadmin">{isArabic ? "مشرف عام" : "Super Admin"}</option>}
            </Select>
            <Select label="" aria-label={isArabic ? "— الوحدة —" : "— Unité —"} wrapperClassName="min-w-0 [&>label]:sr-only"
              value={userForm.unitId}
              onChange={(e) => setUserForm((f) => ({ ...f, unitId: e.target.value }))}
              className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-300 font-bold focus:ring-1 focus:ring-emerald-500/40 focus:outline-none cursor-pointer"
            >
              <option value="">{isArabic ? "— الوحدة —" : "— Unité —"}</option>
              {units.map((u) => (
                <option key={u.id} value={u.code}>
                  {u.code} · {isArabic ? u.nameAr : u.nameFr}
                </option>
              ))}
            </Select>
            <Input label={isArabic ? "كلمة مرور (8+)" : "Mot de passe (8+)"} wrapperClassName="min-w-0 [&>label]:sr-only"
              type="password"
              value={userForm.password}
              onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
              placeholder={isArabic ? "كلمة مرور (8+)" : "Mot de passe (8+)"}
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
          </form>
        )}

        {msg && <p className="text-xs text-slate-400 bg-white/5 border border-white/10 px-3 py-2 rounded-lg">{msg}</p>}
        {loadError && <p role="alert" className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 px-3 py-2 rounded-lg">{loadError}</p>}

        <div className="space-y-2">
          {users.length === 0 && loaded && !loadError ? (
            <p className="text-xs text-gray-400 text-center py-4">
              {isArabic ? "لا توجد حسابات كادر بعد." : "Aucun compte enregistré."}
            </p>
          ) : (
            users.map((user) => (
              <Card key={user.agentId} className="bg-gray-800/40 border border-white/5 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[10px] text-gray-400">{user.agentId}</span>
                    <span className="text-xs font-bold text-slate-100">{user.name}</span>
                    <Badge className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${
                      user.role === "commander" ? "bg-amber-500/10 text-amber-400"
                      : user.role === "superadmin" ? "bg-purple-500/10 text-purple-400"
                      : "bg-emerald-500/10 text-emerald-400"
                    }`}>
                      {roleLabel(user.role, isArabic)}
                    </Badge>
                    <Badge className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${
                      user.isActive ? "bg-emerald-500/10 text-emerald-400" : "bg-red-500/10 text-red-400"
                    }`}>
                      {isArabic ? (user.isActive ? "نشط" : "موقوف") : (user.isActive ? "Actif" : "Bloqué")}
                    </Badge>
                  </div>
                  <p className="text-[10px] text-gray-400 mt-0.5 font-mono">
                    {units.find((u) => u.code === user.unitId)?.nameAr || user.unitId}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {canDeleteUser(user) && (
                    <Button variant="secondary" type="button"
                      onClick={() => setConfirmState({
                        title: isArabic ? "حذف الحساب" : "Supprimer le compte",
                        message: isArabic ? `حذف حساب "${user.name}" نهائياً؟` : `Supprimer le compte de "${user.name}" ?`,
                        onConfirm: () => handleDeleteUser(user),
                      })}
                      disabled={busy}
                      className="p-1.5 text-gray-400 hover:text-red-400 hover:bg-red-950/20 rounded-lg cursor-pointer transition-colors"
                      title={isArabic ? "حذف الحساب" : "Supprimer le compte"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {canModifyUser(user) && (
                    <Button variant="secondary" type="button"
                      onClick={() => handleToggleUser(user)}
                      disabled={busy}
                      className="p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-emerald-950/20 rounded-lg cursor-pointer transition-colors"
                      title={isArabic ? "تفعيل / إيقاف" : "Activer / Bloquer"}
                    >
                      <Lock
                        className={`h-3.5 w-3.5 ${!user.isActive ? "text-red-400" : ""}`}
                      />
                    </Button>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      </Card>
      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        confirmLabel={isArabic ? "حذف نهائياً" : "Supprimer"}
        danger
        onConfirm={() => {
          confirmState?.onConfirm();
          setConfirmState(null);
        }}
        onCancel={() => setConfirmState(null)}
        lang={lang}
      />
    </div>
  );
}
