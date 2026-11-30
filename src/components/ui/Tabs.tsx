import * as Primitive from "@radix-ui/react-tabs";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";
export const Tabs = Primitive.Root;
export function TabsList({ className, ...props }: ComponentProps<typeof Primitive.List>) { return <Primitive.List {...props} className={cn("inline-flex flex-wrap gap-2 rounded-control bg-panel p-1 text-foreground", className)} />; }
export function TabsTrigger({ className, ...props }: ComponentProps<typeof Primitive.Trigger>) { return <Primitive.Trigger {...props} className={cn("ui-focus rounded-control px-4 py-2 font-bold text-label data-[state=active]:bg-danger data-[state=active]:text-white disabled:opacity-60", className)} />; }
export function TabsContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) { return <Primitive.Content {...props} className={cn("ui-focus py-4 text-foreground", className)} />; }
