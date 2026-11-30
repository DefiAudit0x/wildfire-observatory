import { useRef, type ReactNode, type ComponentProps } from "react";
import * as Primitive from "@radix-ui/react-dialog";
import { cn } from "../../lib/cn";
import { Button } from "./Button";
export interface DialogProps extends ComponentProps<typeof Primitive.Root> {
  title: string; description: string; closeLabel: string; children: ReactNode;
  trigger?: ReactNode; dir?: "rtl" | "ltr"; suppressEscape?: boolean; onCancel?: () => void; className?: string;
}
/** Radix owns the trap and restoration. No second useModalA11y trap is installed. */
export function Dialog({ title, description, closeLabel, trigger, dir, suppressEscape, onCancel, className, children, ...props }: DialogProps) {
  const previousFocus = useRef<HTMLElement | null>(null);
  return <Primitive.Root {...props} onOpenChange={(open) => { if (!open) onCancel?.(); props.onOpenChange?.(open); }}>
    {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
    <Primitive.Portal><Primitive.Overlay className="ui-overlay" /><div className="ui-dialog-position"><Primitive.Content dir={dir} className={cn("ui-dialog ui-surface ui-focus", className)}
      onOpenAutoFocus={() => { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={(event) => { if (!trigger && previousFocus.current?.isConnected) { event.preventDefault(); previousFocus.current.focus(); } }}
      onEscapeKeyDown={(event) => { if (suppressEscape) event.preventDefault(); }}>
      <div className="grid gap-4"><Primitive.Title className="text-body font-bold">{title}</Primitive.Title><Primitive.Description className="text-label text-muted">{description}</Primitive.Description>{children}<Primitive.Close asChild><Button variant="secondary">{closeLabel}</Button></Primitive.Close></div>
    </Primitive.Content></div></Primitive.Portal>
  </Primitive.Root>;
}
