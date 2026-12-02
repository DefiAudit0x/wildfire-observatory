import { useState } from "react";
import { Phone, ShieldAlert, CheckCircle, AlertTriangle, Info, Search } from "lucide-react";
import { WilayaStatus } from "../types";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Input } from "./ui/Input";

interface WilayaListProps {
  wilayas: WilayaStatus[];
  lang: "ar" | "fr";
}

const SEVERITY_ORDER: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, safe: 0, unknown: 0 };

export default function WilayaList({ wilayas, lang }: WilayaListProps) {
  const isArabic = lang === "ar";
  const [searchQuery, setSearchQuery] = useState("");

  const sortedWilayas = [...wilayas]
    .filter((w) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return w.nameAr.toLowerCase().includes(q) || w.nameFr.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const sev = SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
      if (sev !== 0) return sev;
      const impact = b.activeFires + b.satelliteHotspots - (a.activeFires + a.satelliteHotspots);
      if (impact !== 0) return impact;
      return isArabic ? a.nameAr.localeCompare(b.nameAr, "ar") : a.nameFr.localeCompare(b.nameFr, "fr");
    });

  const getSeverityBadge = (sev: string) => {
    switch (sev) {
      case "critical":
        return {
          bg: "bg-danger/10 border-danger/30 text-danger",
          textAr: "كارثي",
          textFr: "Critique",
        };
      case "high":
        return {
          // R-31: Orange keeps high risk visually distinct from medium amber.
          bg: "bg-orange/10 border-orange/30 text-orange",
          textAr: "مرتفع",
          textFr: "Élevé",
        };
      case "medium":
        return {
          bg: "bg-amber/10 border-amber/30 text-amber",
          textAr: "متوسط",
          textFr: "Moyen",
        };
      case "low":
        // ARC-M22 fix: a LOW-severity zone used to fall into the default
        // branch and show the same green "Stable / Sûr" badge as a fully safe
        // zone — a false sense of security. Low activity gets its own distinct
        // badge.
        return {
          bg: "bg-phosphor/10 border-phosphor/30 text-phosphor",
          textAr: "نشاط محدود",
          textFr: "Activité limitée",
        };
      default:
        return {
          bg: "bg-elevated/10 border-control-border/30 text-text",
          textAr: "غير معروف : لا رصد حديث مؤكد",
          textFr: "Inconnu : aucune observation récente confirmée",
        };
    }
  };

  return (
    <Card className="bg-elevated border border-border rounded-md p-4 " dir={isArabic ? "rtl" : "ltr"}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="text-phosphor">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-text">
              {isArabic ? "حالة الولايات والمناطق في شمال إفريقيا" : "Statut des Wilayas et Régions (Afrique du Nord)"}
            </h3>
            <p className="text-xs text-muted mt-0.5">
              {isArabic ? "مستوى التأثر الفعلي وإجراءات الحماية الميدانية" : "Niveaux de menace et mesures d'urgence régionales"}
            </p>
          </div>
        </div>
      </div>

      <div className="px-1 pb-3">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 h-3.5 w-3.5 text-muted" />
          <Input
            label={isArabic ? "ابحث عن ولاية أو منطقة..." : "Rechercher une wilaya ou région..."}
            wrapperClassName="relative [&>label]:sr-only"
            dir={isArabic ? "rtl" : "ltr"}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isArabic ? "ابحث عن ولاية أو منطقة..." : "Rechercher une wilaya ou région..."}
            className="w-full bg-panel border border-control-border rounded-sm min-h-11 py-1.5 pl-9 pr-3 text-xs text-text placeholder:text-muted  focus:border-amber/40"
          />
        </div>
      </div>

      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
        {sortedWilayas.map((w) => {
          const badge = getSeverityBadge(w.severity);
          return (
            <div
              key={w.nameAr}
              className="border-b border-border py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-bold text-sm text-text">
                    {isArabic ? w.nameAr : w.nameFr}
                  </h4>
                  <Badge variant="severity" tone={w.severity === "critical" || w.severity === "high" ? "danger" : w.severity === "medium" ? "warning" : w.severity === "low" ? "success" : "neutral"} className={`px-2 py-0.5 text-xs rounded-sm border font-bold ${badge.bg}`}>
                    {isArabic ? badge.textAr : badge.textFr}
                  </Badge>
                </div>
                
                {w.observationCoverage === "unavailable" && (
                  <p className="text-xs text-amber">{isArabic ? "تغطية الرصد غير متاحة لهذه المنطقة" : "Couverture d'observation indisponible pour cette région"}</p>
                )}
                {/* Metric detail */}
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted font-medium">
                  <span className="flex items-center gap-1">
                    {isArabic ? "بلاغات:" : "Signalements :"} <strong className="text-text font-mono">{w.activeFires}</strong>
                  </span>
                  <span className="flex items-center gap-1">
                    {isArabic ? "أقمار:" : "Satellites :"} <strong className="text-text font-mono">{w.satelliteHotspots}</strong>
                  </span>
                </div>
              </div>

              {/* Status Action area */}
              <div className="flex flex-wrap items-center gap-3 self-start md:self-auto">
                {w.evacuationRecommended ? (
                  <div className="bg-danger/10 text-danger text-xs py-1 px-2.5 rounded font-bold border border-danger/20 flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    {/* Fix 25 (WIL-1): the flag means "a fresh critical
                        citizen report", not an official evacuation order —
                        say so, and never assert "no orders" when it is off. */}
                    <span>{isArabic ? "بلاغات حرجة حديثة : يُنصح بالإخلاء" : "Évacuation conseillée (signalements récents)"}</span>
                  </div>
                ) : (
                  <div className="bg-page text-muted text-xs py-1 px-2.5 rounded font-semibold border border-border flex items-center gap-1">
                    <CheckCircle className="h-3 w-3 text-phosphor" />
                    <span>{isArabic ? "لا بلاغات حرجة حديثة" : "Aucun signalement critique récent"}</span>
                  </div>
                )}

                {/* Emergency Phone call action */}
                <Button asChild variant="secondary" size="sm" className="min-h-11 p-2 bg-page hover:bg-page text-text hover:text-danger rounded-md border-control-border hover:border-danger transition-colors gap-1 text-xs">
                  <a
                    href={`tel:${w.emergencyPhone}`}
                    title={isArabic ? "اتصال بخلية أزمة الولاية" : "Contacter la cellule de crise"}
                  >
                    <Phone className="h-3.5 w-3.5" />
                    <span className="text-xs font-mono font-semibold">{w.emergencyPhone}</span>
                  </a>
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 border-t border-border pt-3 flex items-start gap-2">
        <Info className="h-4 w-4 text-muted shrink-0 mt-0.5" />
        <p className="text-xs text-muted leading-relaxed italic">
          {isArabic
            ? "الرصد محدود بالمناطق المدعومة ومصادر البيانات المتاحة؛ غياب البلاغات لا يؤكد الأمان. في الطوارئ اتصل بالإغاثة المحلية."
            : "La couverture dépend des régions prises en charge et des sources disponibles ; l'absence de signalements ne confirme pas la sécurité. En urgence, contactez les secours locaux."}
        </p>
      </div>
    </Card>
  );
}
