import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { useState, useEffect, useCallback, useRef } from "react";
import { ScrollText, RefreshCw, Clock, ShieldCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { Language } from "../../types";

interface AuditEntry {
  id: string;
  action: string;
  details: Record<string, unknown>;
  timestamp: string;
}

interface AuditLogProps {
  lang: Language;
  onAuthError: (res: Response) => boolean;
}

const ITEMS_PER_PAGE = 20;

function renderDetails(details: Record<string, unknown>) {
  if (!details || Object.keys(details).length === 0) return null;
  return (
    <div className="mt-2 space-y-1">
      {Object.entries(details).map(([key, value]) => (
        <div key={key} className="flex flex-wrap gap-x-2 text-xs">
          <span className="text-muted font-bold shrink-0">{key}:</span>
          <span className="text-muted break-all">
            {typeof value === "object" ? JSON.stringify(value) : String(value)}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function AuditLog({ lang, onAuthError }: AuditLogProps) {
  const isArabic = lang === "ar";
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  // Fix 32 (AUD-1): a failed load used to render exactly like an empty
  // trail ("No actions recorded") : the operator could not tell "nothing
  // happened" from "the log is unreachable". Follow-up (D8): fetchEntries
  // still rides a raw fetch with no timeout; switching to apiFetch is a
  // separate change, recorded in FIX_PLAN.md.
  const [loadError, setLoadError] = useState<string | null>(null);

  // ARC-M27 fix: onAuthError is an inline prop recreated on every parent
  // render, so its identity in this dependency array re-fetched the whole log
  // on EVERY keystroke typed anywhere in the admin panel. The latest callback
  // lives in a ref; the effect fires on mount only.
  const onAuthErrorRef = useRef(onAuthError);
  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
  });

  // Fix 32b (CodeRabbit review 6031586408, Minor 1): fetchEntries is
  // recreated when isArabic changes and the mount effect re-runs it, but the
  // earlier request was never cancelled : a late failure from the superseded
  // request overwrote the current load's state (banner over a successfully
  // loaded trail), and a late success overwrote entries and reset the page.
  // Only the latest request may write entries/page/loadError/loading.
  const requestSeq = useRef(0);
  const REQUEST_DEADLINE_MS = 10_000;

  const fetchEntries = useCallback(async () => {
    const seq = ++requestSeq.current;
    const isCurrent = () => seq === requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      let res: Response | null = null;
      let responseData: unknown;
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const controller = new AbortController();
        let deadline: ReturnType<typeof setTimeout> | undefined;
        const timedOut = new Promise<never>((_, reject) => {
          deadline = setTimeout(() => {
            controller.abort();
            reject(new Error("Audit request timed out"));
          }, REQUEST_DEADLINE_MS);
        });
        try {
          const result = await Promise.race([
            (async () => {
              const response = await fetch("/api/audit", { credentials: "same-origin", signal: controller.signal });
              return { response, data: response.ok ? await response.json() : undefined };
            })(),
            timedOut,
          ]);
          res = result.response;
          responseData = result.data;
        } catch (err) {
          lastError = err;
        } finally {
          clearTimeout(deadline);
        }
        if (res || !isCurrent()) break;
      }
      if (!res) throw lastError ?? new Error("Audit request timed out");
      if (res.ok) {
        if (Array.isArray(responseData) && isCurrent()) {
          setEntries(responseData);
          setPage(1);
        }
      } else if (isCurrent() && !onAuthErrorRef.current(res)) {
        // Fix 32 (AUD-1): a non-auth failure used to be silent, so the empty
        // list rendered "No actions recorded" for a load that never happened.
        if (isCurrent()) {
          setLoadError(isArabic
            ? `تعذّر تحميل سجل التدقيق (خطأ ${res.status})`
            : `Échec du chargement du journal (erreur ${res.status})`);
        }
      }
    } catch (err) {
      console.error("Failed to load audit log", err);
      if (isCurrent()) {
        setLoadError(isArabic
          ? "تعذّر تحميل سجل التدقيق : تحقق من الاتصال"
          : "Échec du chargement du journal : vérifiez la connexion");
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [isArabic]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  const actionLabel = (action: string): string => {
    const map: Record<string, string> = {
      "admin.login": isArabic ? "دخول مشرف" : "Connexion admin",
      "report.update-status": isArabic ? "تحديث حالة/خطورة بلاغ" : "MAJ signalement",
      "report.delete": isArabic ? "حذف بلاغ" : "Suppression signalement",
      "volunteer.approve": isArabic ? "اعتماد متطوع" : "Approbation bénévole",
    };
    return map[action] || action;
  };

  const totalPages = Math.max(1, Math.ceil(entries.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginated = entries.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  return (
    <Card className="bg-elevated border border-border-subtle rounded-card p-5  space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="font-extrabold text-sm text-text flex items-center gap-2">
          <ScrollText className="h-4 w-4 text-amber" />
          {isArabic ? "سجل تدقيق إجراءات المشرفين" : "Journal d'audit des actions admin"}
        </h3>
        <Button variant="secondary" type="button"
          onClick={fetchEntries}
          disabled={loading}
          className="px-3 py-1.5 bg-elevated hover:bg-hover border border-border-subtle rounded-card text-xs font-bold text-text flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          {isArabic ? "تحديث" : "Rafraîchir"}
        </Button>
      </div>

      <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
        {/* Fix 32 (AUD-1): a failed load renders an error banner, never the
            empty message. A failed refresh keeps the old entries visible
            UNDER the banner : blanking the list would destroy information
            the operator still needs. */}
        {loadError && entries.length === 0 ? (
          <div role="alert" className="text-center py-10 text-xs text-danger">
            {loadError}
          </div>
        ) : (
          <>
            {loadError && (
              <Card role="alert" className="rounded-card border border-danger/20 bg-danger/10 px-3 py-2 text-xs text-danger">
                {loadError}
              </Card>
            )}
            {entries.length === 0 && !loading ? (
              <div className="text-center py-10 text-xs text-muted">
                {isArabic ? "لا توجد إجراءات مسجلة بعد." : "Aucune action enregistrée pour l'instant."}
              </div>
            ) : (
              paginated.map((e) => (
                <Card key={e.id} className="bg-page border border-border-subtle rounded-card p-3 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-bold text-text flex items-center gap-1.5">
                      <ShieldCheck className="h-3 w-3 text-amber shrink-0" />
                      {actionLabel(e.action)}
                    </p>
                    {renderDetails(e.details)}
                  </div>
                  <span className="text-xs text-muted font-mono shrink-0 flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {new Date(e.timestamp).toLocaleString(isArabic ? "ar-DZ" : "fr-DZ")}
                  </span>
                </Card>
              ))
            )}
          </>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-1">
          <Button variant="secondary" type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={safePage <= 1}
            className="p-2 bg-elevated hover:bg-hover border border-border-subtle rounded-card text-text flex items-center gap-1 text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            {isArabic ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
            {isArabic ? "السابق" : "Précédent"}
          </Button>
          <span className="text-xs text-muted font-mono">{safePage} / {totalPages}</span>
          <Button variant="secondary" type="button"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages}
            className="flex px-2 py-2 bg-elevated hover:bg-hover border border-border-subtle rounded-card text-muted flex items-center gap-1 text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            {isArabic ? "التالي" : "Suivant"}
            {isArabic ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </Button>
        </div>
      )}
    </Card>
  );
}
