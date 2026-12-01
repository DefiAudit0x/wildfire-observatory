import { Activity, MapPin, ShieldCheck, Sparkles } from "lucide-react";
import { Report } from "../../types";
import { useNowTick } from "../../hooks/useNowTick";
import { Card, CardTitle } from "../ui/Card";
import { Badge } from "../ui/Badge";

interface ActivityFeedProps {
  isArabic: boolean;
  reports: Report[];
}

const SEV_CLS: Record<string, string> = {
  low: "border-sky-500/20 bg-sky-500/5",
  medium: "border-amber-500/20 bg-amber-500/5",
  high: "border-orange-500/20 bg-orange-500/5",
  critical: "border-red-500/30 bg-red-500/10",
};

const SEV_DOT: Record<string, string> = {
  low: "bg-sky-400",
  medium: "bg-amber-400",
  high: "bg-orange-400",
  critical: "bg-red-500",
};

function timeAgo(ts: string, isArabic: boolean, now: number): string {
  const diff = now - new Date(ts).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return isArabic ? "الآن" : "à l'instant";
  if (min < 60) return isArabic ? `قبل ${min} د` : `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return isArabic ? `قبل ${h} س` : `il y a ${h} h`;
  return new Date(ts).toLocaleDateString();
}

// ARC-L22: the status chip previously rendered `{isArabic ? rep.status : rep.status}`
// — a dead ternary that showed English machine values in the Arabic UI.
const STATUS_META: Record<string, { ar: string; fr: string; cls: string }> = {
  pending: { ar: "بانتظار التحقق", fr: "En attente", cls: "bg-yellow-500/10 text-yellow-400" },
  verified: { ar: "مُوثّق", fr: "Vérifié", cls: "bg-emerald-500/10 text-emerald-400" },
  resolved: { ar: "معالَج", fr: "Résolu", cls: "bg-blue-500/10 text-blue-400" },
  rejected: { ar: "مرفوض", fr: "Rejeté", cls: "bg-red-500/10 text-red-400" },
};

export default function ActivityFeed({ isArabic, reports }: ActivityFeedProps) {
  // ARC-L22: shared age tick so "قبل N د" advances between data polls.
  const now = useNowTick(30_000);
  const sorted = [...reports]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 30);

  return (
    <Card variant="elevated" className="flex flex-col overflow-hidden p-0 shadow-[0_4px_25px_rgba(0,0,0,0.3)]">
      <div className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
        <Activity className="size-4 text-success" aria-hidden="true" />
        <CardTitle className="text-label">{isArabic ? "النشاط الميداني" : "Flux d'activité terrain"}</CardTitle>
      </div>
      <div tabIndex={0} role="region" aria-label={isArabic ? "النشاط الميداني" : "Flux d'activité terrain"} className="ui-focus max-h-[18rem] flex-1 space-y-2 overflow-y-auto p-3">
        {sorted.map((rep) => {
          const sevCls = SEV_CLS[rep.severity] || SEV_CLS.low;
          const dot = SEV_DOT[rep.severity] || SEV_DOT.low;
          const status = STATUS_META[rep.status] || STATUS_META.pending;
          return (
            <article key={rep.id} className={`space-y-2 rounded-card border p-3 text-start text-label ${sevCls}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 truncate font-bold text-foreground">
                  <span className={`size-2 shrink-0 rounded-full ${dot} ${rep.severity === "critical" ? "motion-safe:animate-ping" : ""}`} aria-hidden="true" />
                  {rep.locationName}
                </span>
                <Badge variant="status" tone={rep.status === "verified" ? "success" : rep.status === "rejected" ? "danger" : rep.status === "resolved" ? "info" : "warning"} className="shrink-0 text-[10px]">{isArabic ? status.ar : status.fr}</Badge>
              </div>
              <div className="flex items-center justify-between text-label text-muted">
                <span className="flex items-center gap-1"><MapPin className="size-3" aria-hidden="true" />{rep.wilaya}</span>
                <span>{timeAgo(rep.timestamp, isArabic, now)}</span>
              </div>
              <div className="flex items-center gap-2 text-label text-muted">
                {rep.reporterType === "official" && <span className="text-warning" aria-label={isArabic ? "رسمي" : "Officiel"}>🛡️</span>}
                {rep.reporterType === "volunteer" && <span className="text-success" aria-label={isArabic ? "متطوع" : "Bénévole"}>💚</span>}
                <span>{isArabic ? "تأكيد" : "Conf"}: {rep.consensusCount}</span>
                {rep.aiVerification && <Badge variant="coverage" tone="success" className="text-[10px]"><Sparkles className="size-3" aria-hidden="true" />{rep.aiVerification.isVerified ? "AI" : "AI?"}</Badge>}
                {rep.reporterType === "official" && <span className="flex items-center gap-1 text-warning"><ShieldCheck className="size-3" aria-hidden="true" />{isArabic ? "رسمي" : "Officiel"}</span>}
              </div>
            </article>
          );
        })}
        {sorted.length === 0 && <p className="py-8 text-center text-label text-muted">{isArabic ? "لا توجد بلاغات حديثة" : "Aucun signalement récent"}</p>}
      </div>
    </Card>
  );
}
