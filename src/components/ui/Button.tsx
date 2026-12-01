import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/cn";

export const buttonVariants = cva("ui-focus inline-flex items-center justify-center gap-2 rounded-control border font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60", {
  variants: {
    variant: {
      primary: "border-danger bg-danger text-on-danger hover:bg-red-700",
      danger: "border-danger-bright bg-elevated text-danger-text hover:bg-red-950",
      secondary: "border-border bg-panel text-foreground hover:bg-slate-800",
      ghost: "border-transparent text-foreground hover:bg-slate-800",
      destructive: "border-red-800 bg-red-800 text-white hover:bg-red-900",
    },
    size: { sm: "min-h-9 px-3 py-1 text-label", md: "min-h-11 px-4 py-2 text-label", lg: "min-h-12 px-6 py-3 text-body", icon: "size-11 shrink-0" },
  }, defaultVariants: { variant: "primary", size: "md" },
});
type IconLabel = { iconOnly: true; "aria-label": string } | { iconOnly?: false; "aria-label"?: string };
export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & IconLabel & {
  loading?: boolean; loadingLabel?: string; asChild?: boolean; children: ReactNode;
};
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant, size, loading = false, loadingLabel, disabled, iconOnly, asChild, children, ...props }: ButtonProps, ref) {
  if ((iconOnly || size === "icon") && !props["aria-label"]) throw new Error("Icon-only Button requires aria-label");
  const Component = asChild ? Slot : "button";
  return <Component ref={ref} type={asChild ? undefined : "button"} {...props} disabled={disabled || loading} aria-disabled={disabled || loading || undefined} aria-busy={loading || undefined} className={cn(buttonVariants({ variant, size: iconOnly ? "icon" : size }), className)}>{asChild ? children : <>{loading && <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}{loading && loadingLabel ? loadingLabel : children}</>}</Component>;
});
