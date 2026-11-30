import { useId, type HTMLAttributes } from "react";
import { cn } from "../../lib/cn";
export type AlertProps = HTMLAttributes<HTMLDivElement> & { title: string; variant?: "info" | "success" | "warning" | "danger" };
export function Alert({ title, variant = "info", className, children, ...props }: AlertProps) { const id = useId(); return <div role={variant === "danger" ? "alert" : "status"} {...props} aria-labelledby={id} className={cn("rounded-card border bg-panel p-4 text-foreground", { "border-info": variant === "info", "border-success": variant === "success", "border-warning": variant === "warning", "border-danger-bright": variant === "danger" }, className)}><h3 id={id} className="font-bold">{title}</h3><div className="text-label text-muted">{children}</div></div>; }
