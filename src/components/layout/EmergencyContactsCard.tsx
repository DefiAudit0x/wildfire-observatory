import { memo } from "react";
import { Phone } from "lucide-react";
import { EMERGENCY_CONTACTS } from "../../utils/emergency";
import { Card } from "../ui/Card";

interface EmergencyContactsCardProps { isArabic: boolean; compact?: boolean; }

function EmergencyContactsCard({ isArabic, compact = false }: EmergencyContactsCardProps) {
  return <Card className={`grid min-w-0 gap-3 border-border bg-elevated p-4 text-start ${compact ? "w-full" : ""}`}>
    <h3 className="flex items-center gap-2 text-sm font-semibold text-text"><Phone className="h-4 w-4 text-amber" />{isArabic ? "أرقام النجدة الرسمية - شمال إفريقيا" : "Numéros de Secours - Afrique du Nord"}</h3>
    <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">{EMERGENCY_CONTACTS.map((contact) => <a key={`${contact.countryFr}-${contact.phone}`} href={`tel:${contact.phone}`} className="flex min-h-11 min-w-0 items-center justify-between gap-2 border border-border bg-panel px-3 py-2 text-sm text-text transition-colors hover:bg-hover"><span className="min-w-0 break-words">{isArabic ? contact.labelAr : contact.labelFr} - {isArabic ? contact.countryAr : contact.countryFr}</span><span className="shrink-0 font-mono text-phosphor">{contact.phone}</span></a>)}</div>
    <p className="text-sm text-muted">{isArabic ? "أرقام رسمية لكل دولة - اضغط للاتصال المباشر." : "Numéros officiels par pays - cliquez pour appeler."}</p>
  </Card>;
}

export default memo(EmergencyContactsCard);
