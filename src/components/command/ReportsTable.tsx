import { useEffect, useMemo, useState } from "react";
import { FileText, Filter, Check, X, CheckCircle2, ShieldAlert } from "lucide-react";
import { Report } from "../../types";
import { useReportModeration } from "../../hooks/useReportModeration";
import { ToastType } from "../ui/ToastStack";
import { Card, CardTitle } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "../ui/Table";

interface ReportsTableProps {
  isArabic: boolean;
  reports: Report[];
  onChanged: () => void;
  /** Toast channel of the owning command surface — ARC-M31: moderation
   * outcomes (success, failure, session expiry) must be user-visible, never
   * a silent button or a console.error swallow. */
  notify: (message: string, type?: ToastType) => void;
}

const STATUS_META: Record<string, { labelAr: string; labelFr: string; cls: string }> = {
  pending: { labelAr: "قيد المراجعة", labelFr: "En attente", cls: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20" },
  // ARC-M31: verified/resolved Arabic wording aligned with AdminPanel — one
  // moderation vocabulary instead of two drifting ones.
  verified: { labelAr: "موثق رسمي", labelFr: "Vérifié", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
  rejected: { labelAr: "مرفوض", labelFr: "Rejeté", cls: "bg-red-500/10 text-red-400 border-red-500/20" },
  resolved: { labelAr: "تم الحل / خمد", labelFr: "Résolu", cls: "bg-blue-500/10 text-blue-400 border-blue-500/20" },
};

const SEVERITY_META: Record<string, { labelAr: string; labelFr: string; cls: string }> = {
  low: { labelAr: "منخفض", labelFr: "Faible", cls: "bg-sky-500/10 text-sky-400 border-sky-500/20" },
  medium: { labelAr: "متوسط", labelFr: "Moyen", cls: "bg-amber-500/10 text-amber-400 border-amber-500/20" },
  high: { labelAr: "مرتفع", labelFr: "Haut", cls: "bg-orange-500/10 text-orange-400 border-orange-500/20" },
  critical: { labelAr: "حرج", labelFr: "Critique", cls: "bg-red-600/20 text-red-400 border-red-500/30 animate-pulse" },
};

export default function ReportsTable({ isArabic, reports, onChanged, notify }: ReportsTableProps) {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const ITEMS_PER_PAGE = 20;

  // ARC-M31: the ONE moderation hook (same endpoint, busy-set, 401 routing
  // and wording as AdminPanel) replaces the hand-rolled fetch that had no
  // 401 handling (expired session = silent button) and swallowed errors
  // into console.error.
  const { updatingIds, updateStatus: postStatus, updateSeverity: postSeverity } = useReportModeration(isArabic, {
    onSettled: onChanged,
    onSessionExpiry: (message) => notify(message, "warning"),
    onError: (message) => notify(message, "error"),
    onSuccess: (message) => notify(message),
  });

  // Local adapter so the JSX keeps its {status} body shape while the call
  // itself runs through the shared hook.
  const updateStatus = (id: string, body: { status?: string; severity?: string }) => {
    if (body.status) postStatus(id, body.status);
    else if (body.severity) postSeverity(id, body.severity);
  };
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: reports.length };
    for (const r of reports) c[r.status] = (c[r.status] || 0) + 1;
    return c;
  }, [reports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return r.locationName?.toLowerCase().includes(q) || r.wilaya?.toLowerCase().includes(q) || r.description?.toLowerCase().includes(q) || (r.reporterName || "").toLowerCase().includes(q);
    });
  }, [reports, statusFilter, search]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  useEffect(() => setPage((current) => Math.min(current, totalPages)), [totalPages]);
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
  const resetPage = () => setPage(1);

  return (
    <Card variant="elevated" className="overflow-hidden p-0 shadow-[0_4px_25px_rgba(0,0,0,0.3)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <div className="flex items-center gap-2">
          <FileText className="size-4 text-warning" aria-hidden="true" />
          <CardTitle className="text-label">{isArabic ? "سجل البلاغات الكامل" : "Registre complet des signalements"}</CardTitle>
          <Badge variant="coverage" tone="neutral" className="text-[10px]">({reports.length})</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label={isArabic ? "تصفية البلاغات" : "Filtres des signalements"}>
          <Filter className="size-4 text-muted" aria-hidden="true" />
          {[
            ["all", isArabic ? "الكل" : "Tous"],
            ["pending", isArabic ? STATUS_META.pending.labelAr : STATUS_META.pending.labelFr],
            ["verified", isArabic ? STATUS_META.verified.labelAr : STATUS_META.verified.labelFr],
            ["rejected", isArabic ? STATUS_META.rejected.labelAr : STATUS_META.rejected.labelFr],
            ["resolved", isArabic ? STATUS_META.resolved.labelAr : STATUS_META.resolved.labelFr],
          ].map(([val, label]) => (
            <Button key={val} type="button" variant={statusFilter === val ? "secondary" : "ghost"} size="sm" aria-pressed={statusFilter === val} onClick={() => { setStatusFilter(val); resetPage(); }} className={statusFilter === val ? "border-warning text-warning" : "text-muted"}>
              {label} ({counts[val] || 0})
            </Button>
          ))}
        </div>
      </div>

      <div className="flex items-end gap-3 border-b border-border-subtle px-4 py-3">
        <Input
          label={isArabic ? "بحث بالموقع، الولاية، الوصف..." : "Rechercher lieu, wilaya, description..."}
          value={search}
          onChange={(event) => { setSearch(event.target.value); resetPage(); }}
          placeholder={isArabic ? "بحث بالموقع، الولاية، الوصف..." : "Rechercher lieu, wilaya, description..."}
          wrapperClassName="min-w-0 flex-1"
        />
        {totalPages > 1 && <span className="shrink-0 pb-2 font-mono text-label text-muted">{safePage}/{totalPages}</span>}
      </div>

      <Table responsive="list" aria-label={isArabic ? "البلاغات" : "Signalements"} containerClassName="max-h-[32rem] overflow-y-auto">
        <TableCaption className="sr-only">{isArabic ? "سجل البلاغات الكامل" : "Registre complet des signalements"}</TableCaption>
        <TableHeader className="bg-page">
          <TableRow>
            <TableHead>{isArabic ? "الموقع" : "Lieu"}</TableHead>
            <TableHead>{isArabic ? "الولاية" : "Wilaya"}</TableHead>
            <TableHead>{isArabic ? "الشدة" : "Sévérité"}</TableHead>
            <TableHead>{isArabic ? "الحالة" : "Statut"}</TableHead>
            <TableHead>{isArabic ? "المُبلّغ" : "Auteur"}</TableHead>
            <TableHead>{isArabic ? "الوقت" : "Heure"}</TableHead>
            <TableHead>{isArabic ? "إجراء" : "Action"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {paginated.map((rep) => {
            const sMeta = STATUS_META[rep.status] || STATUS_META.pending;
            const sevMeta = SEVERITY_META[rep.severity] || SEVERITY_META.low;
            return (
              <TableRow key={rep.id} className="hover:bg-slate-800/40">
                <TableCell data-label={isArabic ? "الموقع" : "Lieu"} className="max-w-[180px] truncate font-bold"><span className="flex items-center gap-2"><span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />{rep.locationName || rep.id}</span></TableCell>
                <TableCell data-label={isArabic ? "الولاية" : "Wilaya"} className="text-muted">{rep.wilaya}</TableCell>
                <TableCell data-label={isArabic ? "الشدة" : "Sévérité"}>
                  <Badge variant="severity" tone={rep.severity === "critical" ? "danger" : rep.severity === "high" ? "warning" : rep.severity === "medium" ? "warning" : "info"} className="text-[10px]">{isArabic ? sevMeta.labelAr : sevMeta.labelFr}</Badge>
                  {rep.status === "pending" && rep.communityConfirmed && <Badge variant="coverage" tone="info" className="ms-1 text-[10px]" title={isArabic ? `أكّده ${rep.consensusCount} من المجتمع` : `Confirmé par ${rep.consensusCount} citoyens`}>{isArabic ? "مؤكد مجتمعياً" : "Confirmé"}</Badge>}
                </TableCell>
                <TableCell data-label={isArabic ? "الحالة" : "Statut"}><Badge variant="status" tone={rep.status === "verified" ? "success" : rep.status === "rejected" ? "danger" : rep.status === "resolved" ? "info" : "warning"} className="text-[10px]">{isArabic ? sMeta.labelAr : sMeta.labelFr}</Badge></TableCell>
                <TableCell data-label={isArabic ? "المُبلّغ" : "Auteur"} className="text-muted">{rep.reporterType === "official" ? "🛡️" : rep.reporterType === "volunteer" ? "💚" : "👤"} {rep.reporterName || "-"}</TableCell>
                <TableCell data-label={isArabic ? "الوقت" : "Heure"} className="font-mono text-muted">{new Date(rep.timestamp).toLocaleDateString()} {new Date(rep.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</TableCell>
                <TableCell data-label={isArabic ? "إجراء" : "Action"}>
                  {rep.status === "pending" && <div className="flex items-center gap-2"><Button type="button" iconOnly aria-label={isArabic ? "تأكيد" : "Vérifier"} title={isArabic ? "تأكيد" : "Vérifier"} variant="secondary" size="icon" disabled={updatingIds.has(rep.id)} onClick={() => updateStatus(rep.id, { status: "verified" })}><Check className="size-4 text-success" aria-hidden="true" /></Button><Button type="button" iconOnly aria-label={isArabic ? "رفض" : "Rejeter"} title={isArabic ? "رفض" : "Rejeter"} variant="danger" size="icon" disabled={updatingIds.has(rep.id)} onClick={() => updateStatus(rep.id, { status: "rejected" })}><X className="size-4" aria-hidden="true" /></Button></div>}
                  {rep.status === "verified" && <Button type="button" variant="secondary" size="sm" disabled={updatingIds.has(rep.id)} onClick={() => updateStatus(rep.id, { status: "resolved" })}><CheckCircle2 className="size-4 text-info" aria-hidden="true" />{isArabic ? "إخماد" : "Résoudre"}</Button>}
                  {rep.status === "rejected" && <span className="text-muted">-</span>}
                  {rep.status === "resolved" && <ShieldAlert className="size-4 text-info" aria-label={isArabic ? "تم الحل" : "Résolu"} />}
                </TableCell>
              </TableRow>
            );
          })}
          {filtered.length === 0 && <TableRow><TableCell data-label={isArabic ? "الحالة" : "Statut"} colSpan={7} className="py-8 text-center text-label text-muted">{isArabic ? "لا توجد بلاغات مطابقة" : "Aucun signalement"}</TableCell></TableRow>}
        </TableBody>
      </Table>
      {totalPages > 1 && <div className="flex items-center justify-center gap-3 border-t border-border-subtle px-4 py-3"><Button type="button" variant="secondary" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}>{isArabic ? "السابق" : "Précédent"}</Button><span className="font-mono text-label text-muted">{safePage} / {totalPages}</span><Button type="button" variant="secondary" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages}>{isArabic ? "التالي" : "Suivant"}</Button></div>}
    </Card>
  );
}
