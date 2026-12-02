import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";
export function Skeleton({ className, label, ...props }: HTMLAttributes<HTMLDivElement> & { label: string }) { return <div {...props} role="status" aria-label={label} aria-busy="true" className={cn("min-h-6 rounded-control border-s-2 border-control-border bg-hover", className)}><span className="sr-only">{label}</span></div>; }
