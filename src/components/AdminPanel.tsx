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
  // Fix 32 (ADM-3): pending flag for the awaited logout : prevents duplicate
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
  // valid HTTP-only cookie behind on any failure : the next remount re-probed
  // it and silently re-authenticated a workstation the operator believed
  // logged out. Boundary: a 200 means the revocation persisted, OR the
  // token was a legacy jti-less token with nothing to revoke (Fix 41c :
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
        push(isArabic ? "تعذّر تسجيل الخروج : تحقق من الاتصال وحاول مجدداً" : "Échec de la déconnexion : vérifiez la connexion et réessayez", "error");
      }
    } catch {
      push(isArabic ? "تعذّر تسجيل الخروج : تحقق من الاتصال وحاول مجدداً" : "Échec de la déconnexion : vérifiez la connexion et réessayez", "error");
    } finally {
      setLoggingOut(false);
    }
  };

  // Session-expiry paths (401 from any surface): the session is already dead,
  // so there is nothing to revoke server-side : clear local state only.
  const logoutLocal = () => {
    setIsAuthenticated(false);
    setPassword("");
  };

  const handleAuthError = (res: Response) => {
    if (res.status === 401) {
      logoutLocal();
      push(isArabic ? "انتهت صلاحية جلستك : سجّل الدخول مجدداً" : "Session expirée : veuillez vous reconnecter", "warning");
      return true;
    }
    return false;
  };

  // ARC-M31: status/severity moderation now runs through the ONE shared hook
  // (same endpoint, busy-set, 401 routing and wording as ReportsTable on the
  // command surface). deleteReport keeps its own busy-set : a different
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
  // shared hook : the call, busy-set, 401 routing and messages live in ONE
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

  // Statistics calculation for the admin summary cards : placed before the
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

  // Fix 32 (ADM-4): safePage clamped only the rendered page : a deletion or
  // refresh that shrank totalPages left the page STATE above it, and Previous
  // then decremented the stale state (5 → 4 while the display stayed 3).
  // Clamp the state whenever the page count changes. This cannot loop:
  // setPage with an identical value bails out of rendering.
  useEffect(() => {
    setPage((p) => Math.min(p, totalPages));
  }, [totalPages]);

  if (authChecking) {
    return (
      <Card id="admin-auth-card" className="max-w-md mx-auto my-12 bg-page/80 border border-border-subtle rounded-card p-8 shadow-[0_10px_50px_rgba(0,0,0,0.8)] text-center space-y-6">
        <div className="mx-auto w-16 h-16 bg-danger/10 border border-danger/20 rounded-card flex items-center justify-center text-danger">
          <RefreshCw className="h-8 w-8 animate-spin" />
        </div>
        <p className="text-sm text-text">{isArabic ? "جارٍ التحقق من الجلسة..." : "Vérification de la session..."}</p>
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
      <StaffManager lang={lang} />
      <Card id="admin-auth-card" className="max-w-md mx-auto my-12 bg-page/80 border border-border-subtle rounded-card p-8 shadow-[0_10px_50px_rgba(0,0,0,0.8)] text-center space-y-6">
        <div className="mx-auto w-16 h-16 bg-danger/10 border border-danger/20 rounded-card flex items-center justify-center text-danger">
          <Shield className="h-8 w-8 " />
        </div>

        <div>
          <h2 className="text-xl font-extrabold  text-text">
            {isArabic ? "لوحة تحكم المشرفين الأمنية" : "Console de Modération Sécurisée"}
          </h2>
          <p className="text-xs text-muted mt-1.5 leading-normal">
            {isArabic
              ? "يرجى إدخال كلمة مرور المشرف لمراجعة بلاغات المواطنين، تعديل حالات الطوارئ، وحذف البلاغات المضللة."
              : "Veuillez entrer le mot de passe administrateur pour modérer les signalements, valider les urgences ou supprimer les spams."}
          </p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
            <Input label={isArabic ? "كلمة المرور" : "Mot de passe"} wrapperClassName="min-w-0 [&>label]:sr-only"
              type="password"
              placeholder={isArabic ? "كلمة المرور" : "Mot de passe"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full bg-page border border-border-subtle rounded-card py-3 pl-11 pr-4 text-sm text-text placeholder:text-muted  focus:ring-2 focus:ring-danger transition-colors font-mono text-center"
            />
          </div>

          {error && (
            <p className="text-xs font-bold text-danger flex items-center gap-1.5 justify-center bg-danger/10 py-2 rounded-card border border-danger/20">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <Button variant="secondary"
            type="submit"
            disabled={loading}
            className="w-full min-h-11 py-3 bg-phosphor hover:bg-phosphor text-page rounded-card text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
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

        <p className="text-xs text-muted font-mono">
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
    // one reportsToCsv uses) so citizen-supplied text : reporter name,
    // location, wilaya, description : cannot inject spreadsheet formulas.
    // csvCell also handles the quote escaping the builder used to do by hand.
    // Fix 8e: the four text columns are force-quoted, as Fix 6's local guard
    // did : the shared guard without quoting changed the CSV shape and broke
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
      {identityIncomplete && <p role="alert" className="text-amber text-sm">{isArabic ? "بعض بيانات المبلغين غير متاحة؛ التصدير غير مكتمل." : "Certaines identités sont indisponibles ; export incomplet."}</p>}

      {/* Admin header */}
      <Card className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-elevated border border-border-subtle p-5 rounded-card ">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 bg-success/10 border border-success/20 rounded-card flex items-center justify-center text-success">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-text">
                {isArabic ? "لوحة تحكم المشرف والتدخل الميداني" : "Console d'Administration & Gestion"}
              </h2>
              <Badge className="bg-success/10 text-text text-xs font-bold px-2 py-0.5 rounded-card ">
                {isArabic ? "أدمن نشط" : "Admin Connecté"}
              </Badge>
            </div>
            <p className="text-xs text-muted mt-1">
              {isArabic
                ? "لديك الصلاحية الكاملة لتعديل بلاغات المواطنين، ترقية البلاغات، أو تصفية البلاغات المضللة."
                : "Droits de modération complets sur la base de données citoyenne."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end md:self-auto">
          <Button variant="secondary" type="button" aria-label={"Refresh Data"}
            onClick={onRefresh}
            className="p-2.5 bg-page hover:bg-hover text-muted hover:text-text rounded-card border border-border-subtle transition-colors cursor-pointer"
            title="Refresh Data"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>

          <Button variant="secondary" type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="px-4 py-2 bg-danger hover:bg-danger text-on-danger rounded-card text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-card text-xs font-bold transition-colors cursor-pointer border ${
              activeSection === tab.id
                ? "bg-danger/15 border-danger/20 text-danger"
                : "bg-elevated border-border-subtle text-muted hover:text-text"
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
        <Card className="bg-panel border border-border-subtle p-4 rounded-card space-y-1">
          <p className="text-xs text-muted">{isArabic ? "إجمالي البلاغات" : "Total signalements"}</p>
          <p className="text-2xl font-black text-text">{reports.length}</p>
        </Card>
        <Card className="bg-panel border border-border-subtle p-4 rounded-card space-y-1">
          <p className="text-xs text-amber font-bold">{isArabic ? "بلاغات قيد المراجعة" : "En attente"}</p>
          <p className="text-2xl font-black text-amber">{pendingReports.length}</p>
        </Card>
        <Card className="bg-panel border border-border-subtle p-4 rounded-card space-y-1">
          <p className="text-xs text-success font-bold">{isArabic ? "بلاغات موثقة رسمياً" : "Vérifiés"}</p>
          <p className="text-2xl font-black text-success">{verifiedReports.length}</p>
        </Card>
        <Card className="bg-panel border border-border-subtle p-4 rounded-card space-y-1">
          <p className="text-xs text-info font-bold">{isArabic ? "بلاغات تم إخمادها" : "Éteints / Résolus"}</p>
          <p className="text-2xl font-black text-info">{resolvedReports.length}</p>
        </Card>
      </div>

      {/* Search / Filter / Export Toolbar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
          <Input label={isArabic ? "ابحث عن ولاية، موقع، وصف، أو مُبلغ..." : "Rechercher wilaya, lieu, description, rapporteur..."} wrapperClassName="min-w-0 [&>label]:sr-only"
            type="text"
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
            placeholder={isArabic ? "ابحث عن ولاية، موقع، وصف، أو مُبلغ..." : "Rechercher wilaya, lieu, description, rapporteur..."}
            className="w-full bg-page border border-border-subtle rounded-card py-2.5 pl-10 pr-4 text-xs text-text placeholder:text-muted  focus:ring-1 focus:ring-danger/40 transition-colors"
          />
        </div>
        <Select label="" aria-label={isArabic ? "جميع الحالات" : "Tous les états"} wrapperClassName="min-w-0 [&>label]:sr-only"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="bg-page border border-border-subtle rounded-card px-3 py-2.5 text-xs text-text font-bold focus:ring-1 focus:ring-danger/40  cursor-pointer"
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
          className="px-4 py-2.5 bg-success/15 hover:bg-success/25 border border-success/20 text-success rounded-card text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Download className="h-4 w-4" />
          <span>{isArabic ? "تصدير CSV" : "Exporter CSV"}</span>
        </Button>
      </div>

      {/* Moderation List */}
      <Card className="bg-elevated border border-border-subtle rounded-card p-5  space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-extrabold text-sm text-text">
            {isArabic ? "إدارة وتعديل بلاغات المواطنين" : "Gestion active des signalements"}
          </h3>
          <span className="text-xs text-muted font-mono">
            {isArabic ? `${filteredReports.length} بلاغ (صفحة ${safePage}/${totalPages})` : `${filteredReports.length} signalements (page ${safePage}/${totalPages})`}
          </span>
        </div>

        <div className="space-y-4 max-h-[600px] overflow-y-auto pr-1">
          {paginatedReports.length === 0 ? (
            <div className="text-center py-12 text-xs text-muted">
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
                className={`bg-page p-4 rounded-card border transition-colors flex flex-col xl:flex-row gap-4 items-start xl:items-center justify-between ${
                  updatingIds.has(rep.id) || deletingIds.has(rep.id) ? "pointer-events-none" : ""
                } ${
                  rep.status === "rejected" ? "border-danger/20" : "border-border-subtle"
                }`}
              >
                {/* Left Side: Report info */}
                <div className="flex gap-4 items-start flex-1">
                  {rep.hasImage ? (
                    <img
                      src={`/api/reports/${encodeURIComponent(rep.id)}/image`}
                      className="w-20 h-16 object-cover rounded-card border border-border-subtle shrink-0 mt-1"
                      alt="Report"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-20 h-16 bg-page rounded-card border border-border-subtle flex items-center justify-center text-2xl shrink-0">

                    </div>
                  )}

                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-extrabold text-sm text-text truncate">{rep.locationName}</h4>
                      <Badge className="bg-hover text-text text-xs px-2 py-0.5 rounded font-bold">
                        {rep.wilaya}
                      </Badge>

                      {/* Status Badges */}
                      {rep.status === "pending" && (
                        <Badge className="bg-amber/10 border border-amber/30 text-amber text-xs px-1.5 py-0.5 rounded font-bold ">
                          {isArabic ? "قيد المراجعة" : "En attente"}
                        </Badge>
                      )}
                      {rep.status === "verified" && (
                        <Badge className="bg-success/10 border border-success/30 text-success text-xs px-1.5 py-0.5 rounded font-bold  ">
                          {isArabic ? "موثق رسمي" : "Vérifié"}
                        </Badge>
                      )}
                      {rep.status === "resolved" && (
                        <Badge className="bg-info/10 border border-info/20 text-info text-xs px-1.5 py-0.5 rounded font-bold ">
                          {isArabic ? "تم الحل / خمد" : "Résolu / Éteint"}
                        </Badge>
                      )}
                      {rep.status === "rejected" && (
                        <Badge className="bg-danger/10 border border-danger/20 text-danger text-xs px-1.5 py-0.5 rounded font-bold ">
                          {isArabic ? "بلاغ مضلل / مرفوض" : "Rejeté / Spam"}
                        </Badge>
                      )}

                      {/* Severity Badges */}
                      <Badge className={`text-xs px-1.5 py-0.5 rounded font-bold  ${
                        rep.severity === "critical" ? "bg-danger text-on-danger" :
                        rep.severity === "high" ? "bg-muted/10 text-muted border border-muted/20" :
                        rep.severity === "medium" ? "bg-amber/20 text-amber border border-amber/30" :
                        "bg-hover text-muted"
                      }`}>
                        {rep.severity}
                      </Badge>
                    </div>

                    <p className="text-xs text-text leading-relaxed font-sans">{rep.description}</p>

                    {/* Reporter Metadata */}
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted font-mono">
                      <span className="flex items-center gap-1">
                        <User className="h-3 w-3" />
                        <span>{rep.reporterName || (isArabic ? "مواطن مجهول" : "Anonyme")} ({rep.reporterType})</span>
                      </span>
                      {rep.reporterPhone && (
                        <a href={`tel:${rep.reporterPhone}`} className="flex items-center gap-1 hover:text-danger">
                          <Phone className="h-3 w-3" />
                          <span>{rep.reporterPhone}</span>
                        </a>
                      )}
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        <span>{new Date(rep.timestamp).toLocaleString()}</span>
                      </span>
                      <Badge className="bg-page px-1.5 py-0.5 rounded border border-border-subtle">
                        ID: {rep.id}
                      </Badge>
                    </div>

                    {/* AI Verification Overlay if any */}
                    {rep.aiVerification && (
                      <Card className="bg-page border border-info/20 p-2.5 rounded-card text-xs text-info space-y-1">
                        <span className="font-bold flex items-center gap-1 text-info">
                          {isArabic ? "التحليل الذكي للذكاء الاصطناعي:" : "Analyse de Vision IA :"}
                        </span>
                        <p className="italic">{rep.aiVerification.aiComments}</p>
                        <p className="text-xs text-info font-mono">
                          {isArabic ? "درجة ثقة الذكاء الاصطناعي: " : "Indice de confiance : "}{rep.aiVerification.confidence}% |
                          {isArabic ? " العلامات المكتشفة: " : " Signes détectés : "}{rep.aiVerification.detectedSigns.join(", ")}
                        </p>
                      </Card>
                    )}
                  </div>
                </div>

                {/* Right Side: Action Control Tools */}
                <div className="flex flex-row xl:flex-col gap-2.5 w-full xl:w-auto shrink-0 border-t xl:border-t-0 border-border-subtle pt-3 xl:pt-0 justify-end items-center">

                  {/* Severity Adjuster */}
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted hidden xl:inline">{isArabic ? "الخطورة:" : "Gravité:"}</span>
                    <Select label="" aria-label={isArabic ? "الخطورة:" : "Gravité:"} wrapperClassName="min-w-0 [&>label]:sr-only"
                      value={rep.severity}
                      onChange={(e) => updateReportSeverity(rep.id, e.target.value)}
                      className="bg-elevated border border-border-subtle rounded px-2 py-1 text-xs text-text font-bold focus:ring-1 focus:ring-danger "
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
                        className="p-1.5 bg-success/15 hover:bg-success/25 border border-success/20 text-success rounded-card text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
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
                        className="p-1.5 bg-info/15 hover:bg-info/25 border border-info/20 text-info rounded-card text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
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
                        className="p-1.5 bg-danger/10 hover:bg-danger/20 border border-danger/20 text-danger rounded-card text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                        title="Reject / Mark as Spam"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>{isArabic ? "رفض" : "Rejeter"}</span>
                      </Button>
                    )}

                    {/* Delete button */}
                    <Button variant="secondary" type="button"
                      onClick={() => deleteReport(rep.id)}
                      className="p-1.5 bg-elevated hover:bg-danger/10 border border-border-subtle hover:border-danger/20 text-muted hover:text-danger rounded-card text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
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
              className="px-4 py-2 bg-elevated hover:bg-hover border border-border-subtle rounded-card text-xs font-bold text-text disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              {isArabic ? "السابق" : "Précédent"}
            </Button>
            <span className="text-xs text-muted font-mono">{safePage} / {totalPages}</span>
            <Button variant="secondary" type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="px-4 py-2 bg-elevated hover:bg-hover border border-border-subtle rounded-card text-xs font-bold text-text disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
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
