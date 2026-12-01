import { Radio, AlertTriangle, Shield, Users, Truck, HeartHandshake } from "lucide-react";
import { Report, SatelliteHotspot, TrappedSOS } from "../../types";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { RegisteredTeam } from "./registeredTeams";

export interface UserLocationData {
  deviceId: string;
  lat: number;
  lng: number;
  name: string;
  role: string;
  lastSeen: string;
}

interface StatCardsProps {
  isArabic: boolean;
  reports: Report[];
  satellites: SatelliteHotspot[];
  sosCalls: TrappedSOS[];
  activeUsers: UserLocationData[];
  registeredTeams: RegisteredTeam[];
}

type Metric = {
  label: string;
  count: string | number;
  detail: string;
  tone: "danger" | "warning" | "success" | "info" | "neutral";
  icon: typeof Radio;
  urgent?: boolean;
};

export default function StatCards({ isArabic, reports, satellites, sosCalls, activeUsers, registeredTeams }: StatCardsProps) {
  const totalFires = reports.filter((r) => r.status !== "resolved" && r.status !== "rejected").length;
  const criticalFires = reports.filter((r) => (r.status === "pending" || r.status === "verified") && r.severity === "critical").length;
  const verifiedReports = reports.filter((r) => r.status === "verified").length;
  const totalVolunteers = activeUsers.filter((u) => u.role === "volunteer").length;
  const totalOfficials = activeUsers.filter((u) => u.role === "official").length;
  const activeSosCount = sosCalls.filter((s) => s.status === "active").length;
  const pcTeams = registeredTeams.filter((t) => t.type === "protection_civile" && t.active !== false);
  const volTeams = registeredTeams.filter((t) => t.type === "volunteers" && t.active !== false);
  const pcEnRoute = pcTeams.filter((t) => t.activeMission).length;
  const volEnRoute = volTeams.filter((t) => t.activeMission).length;

  const metrics: Metric[] = [
    {
      label: isArabic ? "استغاثات SOS" : "SOS Actifs",
      count: activeSosCount,
      detail: isArabic ? "نداءات محاصرين جارية" : "Appels citoyens piégés",
      tone: "danger",
      icon: Radio,
      urgent: activeSosCount > 0,
    },
    {
      label: isArabic ? "حرائق نشطة" : "Feux actifs",
      count: totalFires,
      detail: criticalFires > 0 ? `${criticalFires} ${isArabic ? "حرجة" : "critiques"}` : "",
      tone: "danger",
      icon: AlertTriangle,
    },
    {
      label: isArabic ? "مؤكدة" : "Vérifiés",
      count: verifiedReports,
      detail: reports.length > 0 ? `${((verifiedReports / reports.length) * 100).toFixed(0)}% ${isArabic ? "من المجموع" : "du total"}` : "",
      tone: "success",
      icon: Shield,
    },
    {
      label: isArabic ? "أقمار صناعية" : "Satellites",
      count: satellites.length,
      detail: isArabic ? "بؤرة رصدتها ناسا" : "Hotspots NASA FIRMS",
      tone: "warning",
      icon: Radio,
    },
    {
      label: isArabic ? "متصل الآن" : "En ligne",
      count: activeUsers.length,
      detail: [
        totalVolunteers > 0 ? `${totalVolunteers} ${isArabic ? "متطوع" : "bénévoles"}` : "",
        totalOfficials > 0 ? `${totalOfficials} ${isArabic ? "رسمي" : "officiels"}` : "",
      ].filter(Boolean).join(" | "),
      tone: "info",
      icon: Users,
    },
    {
      label: isArabic ? "الحماية المدنية" : "Protection Civile",
      count: `${pcEnRoute}/${pcTeams.length}`,
      detail: pcEnRoute > 0 ? `${pcEnRoute} ${isArabic ? "في مهمة" : "en mission"}` : isArabic ? "لا توجد مهمة نشطة" : "Aucune mission active",
      tone: "danger",
      icon: Truck,
    },
    {
      label: isArabic ? "فرق المتطوعين" : "Équipes Volontaires",
      count: `${volEnRoute}/${volTeams.length}`,
      detail: volEnRoute > 0 ? `${volEnRoute} ${isArabic ? "في مهمة" : "en mission"}` : isArabic ? "لا توجد مهمة نشطة" : "Aucune mission active",
      tone: "success",
      icon: HeartHandshake,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7" aria-label={isArabic ? "إحصاءات القيادة" : "Statistiques de commandement"}>
      {metrics.map(({ label, count, detail, tone, icon: Icon, urgent }) => (
        <Card key={label} variant={urgent ? "status" : "elevated"} className="min-w-0 p-3">
          <div className="mb-1 flex items-center gap-2">
            <Icon className={`size-4 shrink-0 ${urgent ? "text-danger motion-safe:animate-pulse" : tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : tone === "info" ? "text-info" : "text-danger-text"}`} aria-hidden="true" />
            <span className="min-w-0 text-[10px] font-extrabold uppercase tracking-wider text-muted">{label}</span>
          </div>
          <p className="text-2xl font-black text-foreground">{count}</p>
          {detail && <Badge variant="coverage" tone={tone} className="mt-1 text-[10px]">{detail}</Badge>}
        </Card>
      ))}
    </div>
  );
}
