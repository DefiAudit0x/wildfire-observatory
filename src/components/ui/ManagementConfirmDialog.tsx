import { Check, X } from "lucide-react";
import type { Language } from "../../types";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

/** Management-only presentation adapter; action ownership remains with each screen. */
export default function ManagementConfirmDialog({ open, title, message, confirmLabel, cancelLabel, danger = true, confirmDisabled = false, onConfirm, onCancel, lang }: {
  open: boolean; title: string; message: string; confirmLabel: string; cancelLabel?: string;
  danger?: boolean; confirmDisabled?: boolean; onConfirm: () => void; onCancel: () => void; lang: Language;
}) {
  const cancel = cancelLabel || (lang === "ar" ? "إلغاء" : "Annuler");
  return <Dialog open={open} title={title} description={message} closeLabel={cancel} dir={lang === "ar" ? "rtl" : "ltr"} onCancel={onCancel} hideClose className="max-w-sm">
    <div className="flex flex-wrap items-center justify-end gap-2.5">
      <Button variant="secondary" onClick={onCancel}><X className="size-3.5" />{cancel}</Button>
      <Button variant={danger ? "destructive" : "secondary"} disabled={confirmDisabled} onClick={onConfirm}><Check className="size-3.5" />{confirmLabel}</Button>
    </div>
  </Dialog>;
}
