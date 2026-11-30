import * as Primitive from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
export const TooltipProvider = Primitive.Provider;
export interface TooltipProps { children: ReactNode; content: string; dir?: "rtl" | "ltr"; open?: boolean; defaultOpen?: boolean }
/** The child remains responsible for its accessible name; tooltip is supplementary. */
export function Tooltip({ children, content, dir, ...props }: TooltipProps) { return <Primitive.Provider delayDuration={300}><Primitive.Root {...props}><Primitive.Trigger asChild>{children}</Primitive.Trigger><Primitive.Portal><Primitive.Content dir={dir} sideOffset={8} className="ui-floating ui-surface text-label">{content}<Primitive.Arrow className="fill-border" /></Primitive.Content></Primitive.Portal></Primitive.Root></Primitive.Provider>; }
