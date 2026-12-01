import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";
export type CardProps = HTMLAttributes<HTMLDivElement> & { variant?: "page" | "elevated" | "status" };
export function Card({ variant = "elevated", className, ...props }: CardProps) {
  return <div {...props} className={cn("rounded-card border p-4 text-foreground", { "bg-page border-border-subtle": variant === "page", "bg-panel border-border": variant === "elevated", "bg-panel border-s-warning border-s-2 border-border": variant === "status" }, className)} />;
}
export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) { return <h3 {...props} className={cn("text-body font-bold", className)} />; }
export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) { return <p {...props} className={cn("text-label text-muted", className)} />; }
