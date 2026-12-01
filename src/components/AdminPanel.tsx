import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/Tabs";
import { Input } from "./ui/Input";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Badge } from "./ui/Badge";
import { Select } from "./ui/Input";
import { useState, useEffect, useRef } from "react";
import { Lock, Unlock, Shield, Trash2, Check, X, AlertTriangle, RefreshCw, Layers, MapPin, Phone, User, Clock, Search, Download, ScrollText, Building2, BadgeCheck } from "lucide-react";
import { Report, Language } from "../types";
import AuditLog from "./admin/AuditLog";
import SafeZonesManager from "./admin/SafeZonesManager";
import StaffManager from "./admin/StaffManager";
import BadgeManager from "./admin/BadgeManager";
import ConfirmDialog from "./ui/ManagementConfirmDialog";
import { ToastStackAdapter as ToastStack } from "./ui/Toast";
import { useToasts } from "./ui/Toast";
import { apiFetch } from "../utils/adminApi";
import { csvCell } from "../utils/export";
import { useReportModeration } from "../hooks/useReportModeration";

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

interface AdminPanelProps {
  reports: Report[];
  onRefresh: () => void;
  lang: Language;
}

export default function AdminPanel({ reports, onRefresh, lang }: AdminPanelProps) {
  const [password, setPassword] = useState("");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [reporterIdentities, setReporterIdentities] = useState<Record<string, { reporterName?: string; reporterPhone?: string }>>({});
  // Fix 8b: tracks the in-flight identity requests so the CSV export can
  // wait for reporter names instead of writing "" for them.
  const [reporterIdentitiesLoading, setReporterIdentitiesLoading] = useState(false);
  const identityCacheRef = useRef<Record<string, { reporterName?: string; reporterPhone?: string }>>({});
  const identityNextAtRef = useRef(0);
  const [identityIncomplete, setIdentityIncomplete] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Fix 32 (ADM-3): pending flag for the awaited logout — prevents duplicate
  // POSTs from a double-click while revocation is in flight.
  const [loggingOut, setLoggingOut] = useState(false);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [activeSection, setActiveSection] = useState<"reports" | "audit" | "zones" | "staff" | "badges">("reports");
  const ITEMS_PER_PAGE = 20;
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const { toasts, push, dismiss } = useToasts();

  const isArabic = lang === "ar";

  useEffect(() => {
    let cancelled = false;
    const probeSession = async () => {
      try {
        const res = await apiFetch("/api/admin/session", "GET");
        if (!cancelled) setIsAuthenticated(res.ok);
      } catch {
        if (!cancelled) setIsAuthenticated(false);
      } finally {
        if (!cancelled) setAuthChecking(false);
      }
    };
    probeSession();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      identityCacheRef.current = {};
      setReporterIdentities({});
      setReporterIdentitiesLoading(false);
      setIdentityIncomplete(false);
      return;
    }
    let cancelled = false;
    setReporterIdentitiesLoading(true);
    setIdentityIncomplete(false);
    void (async () => {
      for (const report of reports) {
        if (cancelled) return;
        if (identityCacheRef.current[report.id]) continue;
        // Reserve at most 60 requests/minute for identity hydration, leaving
        // room in the shared API bucket for moderation and polling.
        await new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, identityNextAtRef.current - Date.now())));
        if (cancelled) return;
        identityNextAtRef.current = Date.now() + 1000;
        try {
          const res = await apiFetch(`/api/reports/${encodeURIComponent(report.id)}/identity`, "GET");
          if (cancelled) return;
          if (res.status === 401) { setIsAuthenticated(false); return; }
          if (!res.ok) {
            setIdentityIncomplete(true);
            if (res.status === 429) break;
            continue;
          }
          const data: unknown = await res.json();
          if (!data || typeof data !== "object") { setIdentityIncomplete(true); continue; }
          const identity = {
            reporterName: "reporterName" in data && typeof data.reporterName === "string" ? data.reporterName : undefined,
            reporterPhone: "reporterPhone" in data && typeof data.reporterPhone === "string" ? data.reporterPhone : undefined,
          };
          if (cancelled) return;
          identityCacheRef.current[report.id] = identity;
          setReporterIdentities((current) => ({ ...current, [report.id]: identity }));
        } catch {
          if (!cancelled) setIdentityIncomplete(true);
        }
      }
    })().finally(() => { if (!cancelled) setReporterIdentitiesLoading(false); });
    return () => { cancelled = true; };
  }, [isAuthenticated, reports]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
const res = await apiFetch("/api/admin/verify", "POST", { password });

      if (res.ok) {
        setIsAuthenticated(true);
      } else {
        setError(isArabic ? "رمز المرور غير صحيح!" : "Mot de passe incorrect !");
      }
    } catch (err) {
      setError(isArabic ? "حدث خطأ في الاتصال بالخادم" : "Erreur de connexion au serveur");
    } finally {
      setLoading(false);
    }
  };

  // Fix 32 (ADM-3): the local UI switch must wait for the server revocation.
  // Flipping isAuthenticated first and fire-and-forgetting the POST left a
  // valid HTTP-only cookie behind on any failure — the next remount re-probed
  // it and silently re-authenticated a workstation the operator believed
  // logged out. Boundary: a 200 means the revocation persisted, OR the
  // token was a legacy jti-less token with nothing to revoke (Fix 41c —
  // it stays valid until its 24h expiry, the pre-existing legacy
  // behaviour). A 503 means the write failed and the cookie was kept, so
  // the operator retries with the same token.
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const res = await apiFetch("/api/admin/logout", "POST");
      if (res.ok) {
        setIsAuthenticated(false);
        setPassword("");
      } else {
        push(isArabic ? "تعذّر تسجيل الخروج — تحقق من الاتصال وحاول مجدداً" : "Échec de la déconnexion — vérifiez la connexion et réessayez", "error");
      }
    } catch {
      push(isArabic ? "تعذّر تسجيل الخروج — تحقق من الاتصال وحاول مجدداً" : "Échec de la déconnexion — vérifiez la connexion et réessayez", "error");
    } finally {
      setLoggingOut(false);
    }
  };

  // Session-expiry paths (401 from any surface): the session is already dead,
  // so there is nothing to revoke server-side — clear local state only.
  const logoutLocal = () => {
    setIsAuthenticated(false);
    setPassword("");
  };

  const handleAuthError = (res: Response) => {
    if (res.status === 401) {
      logoutLocal();
      push(isArabic ? "انتهت صلاحية جلستك — سجّل الدخول مجدداً" : "Session expirée — veuillez vous reconnecter", "warning");
      return true;
    }
    return false;
  };

  // ARC-M31: status/severity moderation now runs through the ONE shared hook
  // (same endpoint, busy-set, 401 routing and wording as ReportsTable on the
  // command surface). deleteReport keeps its own busy-set — a different
  // endpoint with a confirm-dialog flow.
  const { updatingIds, updateStatus, updateSeverity } = useReportModeration(isArabic, {
    onSettled: onRefresh,
    onSessionExpiry: (message) => {
      logoutLocal();
      push(message, "warning");
    },
    onError: (message) => push(message, "error"),
    onSuccess: (message) => push(message),
  });

  // ARC-M31: the two moderation mutators are now thin delegations to the
  // shared hook — the call, busy-set, 401 routing and messages live in ONE
  // place for both surfaces.
  const updateReportStatus = (id: string, newStatus: string) => updateStatus(id, newStatus);

  const updateReportSeverity = (id: string, newSeverity: string) => updateSeverity(id, newSeverity);

  const deleteReport = (id: string) => {
    setConfirm({
      title: isArabic ? "تأكيد الحذف النهائي" : "Confirmation de suppression",
      message: isArabic ? "هل أنت متأكد من رغبتك في حذف هذا البلاغ نهائياً؟ هذا الإجراء لا يمكن التراجع عنه." : "Êtes-vous sûr de vouloir supprimer définitivement ce signalement ? Cette action est irréversible.",
      confirmLabel: isArabic ? "حذف نهائياً" : "Supprimer",
      onConfirm: async () => {
        setConfirm(null);
        setDeletingIds((prev) => new Set(prev).add(id));
        try {
          const res = await apiFetch(`/api/admin/reports/${id}/delete`, "POST");

          if (res.ok) {
            onRefresh();
            push(isArabic ? "تم حذف البلاغ نهائياً" : "Signalement supprimé définitivement");
          } else if (!handleAuthError(res)) {
            push(isArabic ? "فشل حذف البلاغ" : "Échec de la suppression du signalement", "error");
          }
        } catch (err) {
          console.error(err);
          push(isArabic ? "حدث خطأ أثناء الحذف" : "Erreur lors de la suppression", "error");
        } finally {
          setDeletingIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        }
      },
    });
  };

  // Statistics calculation for the admin summary cards — placed before the
  // early returns below: the page-clamp effect is a hook and hooks must run
  // on every render, including while the auth card is shown.
  const adminReports = reports.map((report) => ({ ...report, ...reporterIdentities[report.id] }));
  const pendingReports = adminReports.filter(r => r.status === "pending");
  const verifiedReports = adminReports.filter(r => r.status === "verified");
  const resolvedReports = adminReports.filter(r => r.status === "resolved");

  const filteredReports = adminReports.filter((r) => {
    const matchesSearch =
      !searchQuery.trim() ||
      (r.locationName || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.wilaya || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.description || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.reporterName || "").toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === "all" || r.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalPages = Math.max(1, Math.ceil(filteredReports.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginatedReports = filteredReports.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  // Fix 32 (ADM-4): safePage clamped only the rendered page — a deletion or
  // refresh that shrank totalPages left the page STATE above it, and Previous
  // then decremented the stale state (5 → 4 while the display stayed 3).
  // Clamp the state whenever the page count changes. This cannot loop:
  // setPage with an identical value bails out of rendering.
  useEffect(() => {
    setPage((p) => Math.min(p, totalPages));
  }, [totalPages]);

  if (authChecking) {
    return (
      <Card id="admin-auth-card" className="max-w-md mx-auto my-12 bg-zinc-950/80 border border-white/5 rounded-2xl p-8 shadow-[0_10px_50px_rgba(0,0,0,0.8)] text-center space-y-6">
        <div className="mx-auto w-16 h-16 bg-red-600/10 border border-red-500/20 rounded-2xl flex items-center justify-center text-red-400">
          <RefreshCw className="h-8 w-8 animate-spin" />
        </div>
        <p className="text-sm text-slate-300">{isArabic ? "جارٍ التحقق من الجلسة..." : "Vérification de la session..."}</p>
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
      <StaffManager lang={lang} />
      <Card id="admin-auth-card" className="max-w-md mx-auto my-12 bg-zinc-950/80 border border-white/5 rounded-2xl p-8 shadow-[0_10px_50px_rgba(0,0,0,0.8)] text-center space-y-6">
        <div className="mx-auto w-16 h-16 bg-red-600/10 border border-red-500/20 rounded-2xl flex items-center justify-center text-red-400">
          <Shield className="h-8 w-8 " />
        </div>

        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-100">
            {isArabic ? "لوحة تحكم المشرفين الأمنية" : "Console de Modération Sécurisée"}
          </h2>
          <p className="text-xs text-gray-400 mt-1.5 leading-normal">
            {isArabic 
              ? "يرجى إدخال كلمة مرور المشرف لمراجعة بلاغات المواطنين، تعديل حالات الطوارئ، وحذف البلاغات المضللة."
              : "Veuillez entrer le mot de passe administrateur pour modérer les signalements, valider les urgences ou supprimer les spams."}
          </p>
        </div>

        <form onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); void handleLogin(event); } }} onSubmit={handleLogin} className="space-y-4">
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input label={isArabic ? "كلمة المرور" : "Mot de passe"} wrapperClassName="min-w-0 [&>label]:sr-only"
              type="password"
              placeholder={isArabic ? "كلمة المرور" : "Mot de passe"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full bg-black/50 border border-white/10 rounded-xl py-3 pl-11 pr-4 text-sm text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-600 transition-all font-mono text-center"
            />
          </div>

          {error && (
            <p className="text-xs font-bold text-red-400 flex items-center gap-1.5 justify-center bg-red-500/5 py-2 rounded-lg border border-red-500/10">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <Button variant="secondary"
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black tracking-wider uppercase shadow-lg shadow-red-600/10 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Unlock className="h-4 w-4" />
                <span>{isArabic ? "ولوج المشرف" : "S'authentifier"}</span>
              </>
            )}
          </Button>
        </form>

        <p className="text-[10px] text-gray-400 font-mono">
          {isArabic ? "الوصول مخصص للمشرفين المعتمدين" : "Accès réservé aux administrateurs autorisés"}
        </p>
      </Card>
      </>
    );
  }

  const exportToCSV = () => {
    if (identityIncomplete) {
      push(isArabic ? "التصدير غير مكتمل: تعذر تحميل بعض بيانات المبلغين. أعد المحاولة لاحقاً." : "Export incomplet : certaines identités sont indisponibles. Réessayez plus tard.", "error");
      return;
    }
    // Fix 8b: every column goes through the shared csvCell guard (the same
    // one reportsToCsv uses) so citizen-supplied text — reporter name,
    // location, wilaya, description — cannot inject spreadsheet formulas.
    // csvCell also handles the quote escaping the builder used to do by hand.
    // Fix 8e: the four text columns are force-quoted, as Fix 6's local guard
    // did — the shared guard without quoting changed the CSV shape and broke
    // Fix 6's operator-export tests on the merged tree.
    const rows = [
      ["ID", "الموقع", "الولاية", "الحالة", "الخطورة", "الوصف", "المُبلغ", "الوقت"].join(","),
      ...adminReports.map((r) =>
        [
          csvCell(r.id),
          csvCell(r.locationName || "", true),
          csvCell(r.wilaya || "", true),
          csvCell(r.status),
          csvCell(r.severity),
          csvCell(r.description || "", true),
          csvCell(r.reporterName || "", true),
          csvCell(r.timestamp),
        ].join(",")
      ),
    ].join("\n");

    const blob = new Blob(["\ufeff" + rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reports_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div id="admin-panel-container" className="space-y-6 w-full animate-fade-in">
      {identityIncomplete && <p role="alert" className="text-amber-300 text-sm">{isArabic ? "بعض بيانات المبلغين غير متاحة؛ التصدير غير مكتمل." : "Certaines identités sont indisponibles ; export incomplet."}</p>}
      
      {/* Admin header */}
      <Card className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-zinc-900/50 border border-white/5 p-5 rounded-2xl shadow-xl">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 bg-emerald-600/10 border border-emerald-500/20 rounded-xl flex items-center justify-center text-emerald-400">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-slate-100">
                {isArabic ? "لوحة تحكم المشرف والتدخل الميداني" : "Console d'Administration & Gestion"}
              </h2>
              <Badge className="bg-emerald-700 text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase">
                {isArabic ? "أدمن نشط" : "Admin Connecté"}
              </Badge>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              {isArabic 
                ? "لديك الصلاحية الكاملة لتعديل بلاغات المواطنين، ترقية البلاغات، أو تصفية البلاغات المضللة."
                : "Droits de modération complets sur la base de données citoyenne."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end md:self-auto">
          <Button variant="secondary" type="button" aria-label={"Refresh Data"}
            onClick={onRefresh}
            className="p-2.5 bg-black/40 hover:bg-zinc-800 text-gray-400 hover:text-white rounded-xl border border-white/5 transition-colors cursor-pointer"
            title="Refresh Data"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
          
          <Button variant="secondary" type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>{isArabic ? "خروج" : "Déconnexion"}</span>
          </Button>
        </div>
      </Card>

      {/* Section Tabs */}
      <Tabs onValueChange={(value) => setActiveSection(value as typeof activeSection)} value={activeSection} dir={isArabic ? "rtl" : "ltr"}>
      <TabsList aria-label={isArabic ? "لوحة تحكم المشرفين الأمنية" : "Console de Modération Sécurisée"} className="flex items-center gap-2 flex-wrap">
        {([
          { id: "reports" as const, labelAr: "إدارة البلاغات", labelFr: "Signalements", icon: <Layers className="h-3.5 w-3.5" /> },
          { id: "badges" as const, labelAr: "رموز الاعتماد", labelFr: "Badges", icon: <BadgeCheck className="h-3.5 w-3.5" /> },
          { id: "audit" as const, labelAr: "سجل التدقيق", labelFr: "Journal d'audit", icon: <ScrollText className="h-3.5 w-3.5" /> },
          { id: "zones" as const, labelAr: "المراكز الآمنة", labelFr: "Centres sûrs", icon: <MapPin className="h-3.5 w-3.5" /> },
          { id: "staff" as const, labelAr: "الكادر والوحدات", labelFr: "Personnel & Unités", icon: <Building2 className="h-3.5 w-3.5" /> },
        ]).map((tab) => (
          <TabsTrigger value={tab.id}
            key={tab.id}
            onClick={() => setActiveSection(tab.id)}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
              activeSection === tab.id
                ? "bg-red-600/15 border-red-500/30 text-red-400"
                : "bg-zinc-900/50 border-white/5 text-slate-400 hover:text-slate-200"
            }`}
          >
            {tab.icon}
            <span>{isArabic ? tab.labelAr : tab.labelFr}</span>
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="audit"><AuditLog lang={lang} onAuthError={handleAuthError} /></TabsContent>

      <TabsContent value="badges"><BadgeManager lang={lang} onAuthError={handleAuthError} /></TabsContent>

      <TabsContent value="zones"><SafeZonesManager lang={lang} onAuthError={handleAuthError} /></TabsContent>

      <TabsContent value="staff"><StaffManager lang={lang} /></TabsContent>

      <TabsContent value="reports" className="space-y-6">
      {/* Admin Quick Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card className="bg-zinc-950/40 border border-white/5 p-4 rounded-xl space-y-1">
          <p className="text-[11px] text-gray-400">{isArabic ? "إجمالي البلاغات" : "Total signalements"}</p>
          <p className="text-2xl font-black text-white">{reports.length}</p>
        </Card>
        <Card className="bg-zinc-950/40 border border-white/5 p-4 rounded-xl space-y-1">
          <p className="text-[11px] text-amber-500 font-bold">{isArabic ? "بلاغات قيد المراجعة" : "En attente"}</p>
          <p className="text-2xl font-black text-amber-500">{pendingReports.length}</p>
        </Card>
        <Card className="bg-zinc-950/40 border border-white/5 p-4 rounded-xl space-y-1">
          <p className="text-[11px] text-emerald-400 font-bold">{isArabic ? "بلاغات موثقة رسمياً" : "Vérifiés"}</p>
          <p className="text-2xl font-black text-emerald-400">{verifiedReports.length}</p>
        </Card>
        <Card className="bg-zinc-950/40 border border-white/5 p-4 rounded-xl space-y-1">
          <p className="text-[11px] text-blue-400 font-bold">{isArabic ? "بلاغات تم إخمادها" : "Éteints / Résolus"}</p>
          <p className="text-2xl font-black text-blue-400">{resolvedReports.length}</p>
        </Card>
      </div>

      {/* Search / Filter / Export Toolbar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input label={isArabic ? "ابحث عن ولاية، موقع، وصف، أو مُبلغ..." : "Rechercher wilaya, lieu, description, rapporteur..."} wrapperClassName="min-w-0 [&>label]:sr-only"
            type="text"
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
            placeholder={isArabic ? "ابحث عن ولاية، موقع، وصف، أو مُبلغ..." : "Rechercher wilaya, lieu, description, rapporteur..."}
            className="w-full bg-black/50 border border-white/10 rounded-xl py-2.5 pl-10 pr-4 text-xs text-slate-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-red-500/40 transition-all"
          />
        </div>
        <Select label="" aria-label={isArabic ? "جميع الحالات" : "Tous les états"} wrapperClassName="min-w-0 [&>label]:sr-only"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-slate-300 font-bold focus:ring-1 focus:ring-red-500/40 focus:outline-none cursor-pointer"
        >
          <option value="all">{isArabic ? "جميع الحالات" : "Tous les états"}</option>
          <option value="pending">{isArabic ? "قيد المراجعة" : "En attente"}</option>
          <option value="verified">{isArabic ? "موثق رسمي" : "Vérifié"}</option>
          <option value="resolved">{isArabic ? "تم الحل / خمد" : "Résolu"}</option>
          <option value="rejected">{isArabic ? "مرفوض" : "Rejeté"}</option>
        </Select>
        <Button variant="secondary" type="button"
          onClick={exportToCSV}
          disabled={reporterIdentitiesLoading || reports.some((report) => !reporterIdentities[report.id])}
          className="px-4 py-2.5 bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/20 text-emerald-400 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Download className="h-4 w-4" />
          <span>{isArabic ? "تصدير CSV" : "Exporter CSV"}</span>
        </Button>
      </div>

      {/* Moderation List */}
      <Card className="bg-zinc-900/40 border border-white/5 rounded-2xl p-5 shadow-lg space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-extrabold text-sm text-slate-200">
            {isArabic ? "إدارة وتعديل بلاغات المواطنين" : "Gestion active des signalements"}
          </h3>
          <span className="text-[10px] text-gray-400 font-mono">
            {isArabic ? `${filteredReports.length} بلاغ (صفحة ${safePage}/${totalPages})` : `${filteredReports.length} signalements (page ${safePage}/${totalPages})`}
          </span>
        </div>

        <div className="space-y-4 max-h-[600px] overflow-y-auto pr-1">
          {paginatedReports.length === 0 ? (
            <div className="text-center py-12 text-xs text-gray-400">
              {isArabic
                ? (searchQuery || statusFilter !== "all"
                    ? "لا توجد بلاغات مطابقة لمعايير البحث."
                    : "لا توجد بلاغات مسجلة في النظام.")
                : "Aucun signalement trouvé."}
            </div>
          ) : (
            paginatedReports.map((rep) => (
              <Card
                key={rep.id}
                className={`bg-black/50 p-4 rounded-xl border transition-all flex flex-col xl:flex-row gap-4 items-start xl:items-center justify-between ${
                  updatingIds.has(rep.id) || deletingIds.has(rep.id) ? "pointer-events-none" : ""
                } ${
                  rep.status === "rejected" ? "border-red-950/40" : "border-white/5"
                }`}
              >
                {/* Left Side: Report info */}
                <div className="flex gap-4 items-start flex-1">
                  {rep.hasImage ? (
                    <img
                      src={`/api/reports/${encodeURIComponent(rep.id)}/image`}
                      className="w-20 h-16 object-cover rounded-lg border border-white/5 shrink-0 mt-1"
                      alt="Report"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-20 h-16 bg-black rounded-lg border border-white/5 flex items-center justify-center text-2xl shrink-0">
                      🔥
                    </div>
                  )}
                  
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-extrabold text-sm text-white truncate">{rep.locationName}</h4>
                      <Badge className="bg-zinc-800 text-gray-300 text-[10px] px-2 py-0.5 rounded font-bold">
                        {rep.wilaya}
                      </Badge>
                      
                      {/* Status Badges */}
                      {rep.status === "pending" && (
                        <Badge className="bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase">
                          {isArabic ? "قيد المراجعة" : "En attente"}
                        </Badge>
                      )}
                      {rep.status === "verified" && (
                        <Badge className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ">
                          {isArabic ? "موثق رسمي" : "Vérifié"}
                        </Badge>
                      )}
                      {rep.status === "resolved" && (
                        <Badge className="bg-blue-500/10 border border-blue-500/30 text-blue-400 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase">
                          {isArabic ? "تم الحل / خمد" : "Résolu / Éteint"}
                        </Badge>
                      )}
                      {rep.status === "rejected" && (
                        <Badge className="bg-red-500/10 border border-red-500/30 text-red-400 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase">
                          {isArabic ? "بلاغ مضلل / مرفوض" : "Rejeté / Spam"}
                        </Badge>
                      )}

                      {/* Severity Badges */}
                      <Badge className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${
                        rep.severity === "critical" ? "bg-red-600 text-white" :
                        rep.severity === "high" ? "bg-orange-500/20 text-orange-400 border border-orange-500/30" :
                        rep.severity === "medium" ? "bg-amber-500/20 text-amber-400 border border-amber-500/30" :
                        "bg-zinc-800 text-gray-400"
                      }`}>
                        {rep.severity}
                      </Badge>
                    </div>

                    <p className="text-xs text-gray-300 leading-relaxed font-sans">{rep.description}</p>
                    
                    {/* Reporter Metadata */}
                    <div className="flex flex-wrap items-center gap-3 text-[10px] text-gray-400 font-mono">
                      <span className="flex items-center gap-1">
                        <User className="h-3 w-3" />
                        <span>{rep.reporterName || (isArabic ? "مواطن مجهول" : "Anonyme")} ({rep.reporterType})</span>
                      </span>
                      {rep.reporterPhone && (
                        <a href={`tel:${rep.reporterPhone}`} className="flex items-center gap-1 hover:text-red-400">
                          <Phone className="h-3 w-3" />
                          <span>{rep.reporterPhone}</span>
                        </a>
                      )}
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        <span>{new Date(rep.timestamp).toLocaleString()}</span>
                      </span>
                      <Badge className="bg-black/40 px-1.5 py-0.5 rounded border border-white/5">
                        ID: {rep.id}
                      </Badge>
                    </div>

                    {/* AI Verification Overlay if any */}
                    {rep.aiVerification && (
                      <Card className="bg-purple-950/10 border border-purple-500/20 p-2.5 rounded-lg text-[11px] text-purple-300 space-y-1">
                        <span className="font-bold flex items-center gap-1 text-purple-400">
                          🤖 {isArabic ? "التحليل الذكي للذكاء الاصطناعي:" : "Analyse de Vision IA :"}
                        </span>
                        <p className="italic">{rep.aiVerification.aiComments}</p>
                        <p className="text-[10px] text-purple-300 font-mono">
                          {isArabic ? "درجة ثقة الذكاء الاصطناعي: " : "Indice de confiance : "}{rep.aiVerification.confidence}% | 
                          {isArabic ? " العلامات المكتشفة: " : " Signes détectés : "}{rep.aiVerification.detectedSigns.join(", ")}
                        </p>
                      </Card>
                    )}
                  </div>
                </div>

                {/* Right Side: Action Control Tools */}
                <div className="flex flex-row xl:flex-col gap-2.5 w-full xl:w-auto shrink-0 border-t xl:border-t-0 border-white/5 pt-3 xl:pt-0 justify-end items-center">
                  
                  {/* Severity Adjuster */}
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-gray-400 hidden xl:inline">{isArabic ? "الخطورة:" : "Gravité:"}</span>
                    <Select label="" aria-label={isArabic ? "الخطورة:" : "Gravité:"} wrapperClassName="min-w-0 [&>label]:sr-only"
                      value={rep.severity}
                      onChange={(e) => updateReportSeverity(rep.id, e.target.value)}
                      className="bg-zinc-900 border border-white/10 rounded px-2 py-1 text-xs text-slate-300 font-bold focus:ring-1 focus:ring-red-500 focus:outline-none"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </Select>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Verify button */}
                    {rep.status !== "verified" && (
                      <Button variant="secondary" type="button"
                        onClick={() => updateReportStatus(rep.id, "verified")}
                        className="p-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/20 text-emerald-400 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                        title="Verify Report"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{isArabic ? "توثيق" : "Valider"}</span>
                      </Button>
                    )}

                    {/* Resolve button */}
                    {rep.status !== "resolved" && (
                      <Button variant="secondary" type="button"
                        onClick={() => updateReportStatus(rep.id, "resolved")}
                        className="p-1.5 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/20 text-blue-400 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                        title="Mark as Resolved"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>{isArabic ? "خمدت" : "Résoudre"}</span>
                      </Button>
                    )}

                    {/* Reject button */}
                    {rep.status !== "rejected" && (
                      <Button variant="secondary" type="button"
                        onClick={() => updateReportStatus(rep.id, "rejected")}
                        className="p-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                        title="Reject / Mark as Spam"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>{isArabic ? "رفض" : "Rejeter"}</span>
                      </Button>
                    )}

                    {/* Delete button */}
                    <Button variant="secondary" type="button"
                      onClick={() => deleteReport(rep.id)}
                      className="p-1.5 bg-zinc-900 hover:bg-red-600/25 border border-white/5 hover:border-red-500/30 text-gray-400 hover:text-red-400 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                      title="Delete Report Permanently"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{isArabic ? "حذف" : "Supprimer"}</span>
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 pt-1">
            <Button variant="secondary" type="button"
              onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
              disabled={safePage <= 1}
              className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg text-xs font-bold text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
            >
              {isArabic ? "السابق" : "Précédent"}
            </Button>
            <span className="text-xs text-gray-400 font-mono">{safePage} / {totalPages}</span>
            <Button variant="secondary" type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg text-xs font-bold text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
            >
              {isArabic ? "التالي" : "Suivant"}
            </Button>
          </div>
        )}
      </Card>
      </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title || ""}
        message={confirm?.message || ""}
        confirmLabel={confirm?.confirmLabel || ""}
        danger
        onConfirm={confirm?.onConfirm || (() => {})}
        onCancel={() => setConfirm(null)}
        lang={lang}
      />
      <ToastStack toasts={toasts} />
    </div>
  );
}
