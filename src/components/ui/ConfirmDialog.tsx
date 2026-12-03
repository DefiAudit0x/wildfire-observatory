import { AlertTriangle, Check, X } from "lucide-react";
import { useModalA11y } from "../../hooks/useModalA11y";
import { Language } from "../../types";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  // Fix 32 (CMD-3): optional busy flag for the confirm button — callers
  // that run an async action on confirm pass true while it is in flight.
  // Default false; all existing callers pass nothing and are unaffected.
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  lang: Language;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = true,
  confirmDisabled = false,
  onConfirm,
  onCancel,
  lang,
}: ConfirmDialogProps) {
  const isArabic = lang === "ar";
  // W-H3: aria-modal/role existed; what was missing was the BEHAVIOR — no
  // focus trap (Tab walked into the page behind) and no Escape. The hook is
  // called unconditionally (rules of hooks) and gated by `enabled: open`;
  // it also restores focus to the trigger element on close.
  const dialogRef = useModalA11y<HTMLDivElement>({
    enabled: open,
    onCancel,
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title">
      <div className="absolute inset-0 bg-overlay" onClick={onCancel} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative bg-elevated border border-border rounded-dialog p-6 w-full max-w-sm space-y-4 animate-fade-in outline-none"
      >
        <div className="flex items-start gap-3">
          <div className={`h-10 w-10 shrink-0 rounded-card flex items-center justify-center ${
            danger ? "bg-danger/10 border border-danger/20 text-danger" : "bg-amber/10 border border-amber/20 text-amber"
          }`}>
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1 min-w-0">
            {/* Fix 30 (DLG-1): the heading is the dialog's accessible
                name, so screen-reader dialog navigation can identify
                which confirmation this is. One static id is safe: only
                one ConfirmDialog is ever open at a time. */}
            <h3 id="confirm-dialog-title" className="font-extrabold text-sm text-text">{title}</h3>
            <p className="text-xs text-muted leading-relaxed">{message}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            onClick={onCancel}
            className="px-4 py-2 bg-panel hover:bg-hover border border-border rounded-control text-xs font-bold text-text flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <X className="h-3.5 w-3.5" />
            {cancelLabel || (isArabic ? "إلغاء" : "Annuler")}
          </button>
          <button
            onClick={onConfirm}
            disabled={confirmDisabled}
            className={`px-4 py-2 rounded-control text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              danger
                ? "bg-danger hover:bg-danger text-on-danger"
                : "bg-phosphor/10 hover:bg-phosphor/15 border border-phosphor/20 text-phosphor"
            }`}
          >
            <Check className="h-3.5 w-3.5" />
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
