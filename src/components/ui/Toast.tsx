import { Toaster as SonnerToaster, toast, type ToasterProps } from "sonner";
import LegacyToastStack, { type ToastItem } from "./ToastStack";
import legacyUseToasts from "../../hooks/useToasts";

/** Exact compatibility facade: same state, max three items, timers, IDs,
 * manual dismissal and permanently mounted polite region as the current app.
 * Keep legacy rendering until screen migration can approve Sonner timing,
 * announcements and gesture differences. Existing call sites are untouched. */
export const useToasts = legacyUseToasts;
export function ToastStackAdapter({ toasts }: { toasts: ToastItem[] }) { return <LegacyToastStack toasts={toasts} />; }
export type { ToastItem, ToastType } from "./ToastStack";

/** Opt-in Sonner surface for future screens; never mount alongside the legacy
 * stack for the same notifications. Direction is explicit for portal content. */
export function Toaster({ dir = "rtl", ...props }: ToasterProps) {
  return <SonnerToaster theme="dark" dir={dir} position="bottom-center" duration={4000} visibleToasts={3} style={{ zIndex: 3000, fontFamily: "var(--font-sans)" }} toastOptions={{ style: { background: "var(--color-elevated)", color: "var(--color-foreground)", borderColor: "var(--color-control-border)", borderRadius: "var(--radius-card)", boxShadow: "none" } }} {...props} />;
}
export { toast };
