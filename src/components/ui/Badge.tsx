import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";
export type BadgeProps = HTMLAttributes<HTMLSpanElement> & { variant?: "severity" | "status" | "role" | "coverage"; tone?: "danger" | "warning" | "success" | "info" | "neutral" };
export function Badge({ variant = "status", tone = "neutral", className, ...props }: BadgeProps) { return <span {...props} data-variant={variant} className={cn("inline-flex items-center gap-1 rounded-control border bg-panel px-2 py-1 text-label font-medium", { "border-danger-bright text-danger-text": tone === "danger", "border-warning text-warning": tone === "warning", "border-success text-success": tone === "success", "border-info text-info": tone === "info", "border-border text-muted": tone === "neutral" }, className)} />; }
