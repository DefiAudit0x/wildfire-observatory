import { useRef, type ReactNode, type ComponentProps } from "react";
import * as Primitive from "@radix-ui/react-dialog";
import { cn } from "../../lib/cn";
import { Button } from "./Button";
export interface DialogProps extends ComponentProps<typeof Primitive.Root> {
  title: string; description: string; closeLabel: string; children: ReactNode;
  trigger?: ReactNode; dir?: "rtl" | "ltr"; suppressEscape?: boolean; onCancel?: () => void; className?: string; customHeader?: boolean; hideClose?: boolean; preventOutsideDismiss?: boolean; fullscreen?: boolean;
}
/** R-31: Fullscreen changes the shared content boundary while Radix retains overlay, focus trap, and scroll ownership. */
export function Dialog({ title, description, closeLabel, trigger, dir, suppressEscape, onCancel, className, customHeader = false, hideClose = false, preventOutsideDismiss = false, fullscreen = false, children, ...props }: DialogProps) {
  const previousFocus = useRef<HTMLElement | null>(null);
  return <Primitive.Root {...props} onOpenChange={(open) => { if (!open) onCancel?.(); props.onOpenChange?.(open); }}>
    {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
    <Primitive.Portal><Primitive.Overlay className="ui-overlay" /><div className="ui-dialog-position"><Primitive.Content data-fullscreen={fullscreen || undefined} dir={dir} {...(customHeader ? { "aria-describedby": undefined } : {})} className={cn("ui-dialog ui-surface ui-focus", className)}
      onOpenAutoFocus={() => { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={(event) => { if (!trigger && previousFocus.current?.isConnected) { event.preventDefault(); previousFocus.current.focus(); } }}
      onPointerDownOutside={(event) => { if (preventOutsideDismiss) event.preventDefault(); }}
      onEscapeKeyDown={(event) => { if (suppressEscape) event.preventDefault(); }}>
      <div className="grid gap-4">{!customHeader && <><Primitive.Title className="text-body font-semibold">{title}</Primitive.Title><Primitive.Description className="text-label text-muted">{description}</Primitive.Description></>}{children}{!hideClose && <Primitive.Close asChild><Button variant="secondary">{closeLabel}</Button></Primitive.Close>}</div>
    </Primitive.Content></div></Primitive.Portal>
  </Primitive.Root>;
}

/** Custom headers must include this title so Radix labels the dialog once. */
export const DialogTitle = Primitive.Title;
