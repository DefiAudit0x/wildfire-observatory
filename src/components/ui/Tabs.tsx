import * as Primitive from "@radix-ui/react-tabs";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";
export const Tabs = Primitive.Root;
export function TabsList({ className, ...props }: ComponentProps<typeof Primitive.List>) { return <Primitive.List {...props} className={cn("inline-flex flex-wrap gap-2 border-b border-border text-foreground", className)} />; }
export function TabsTrigger({ className, ...props }: ComponentProps<typeof Primitive.Trigger>) { return <Primitive.Trigger {...props} className={cn("ui-focus border-b-2 border-transparent px-4 py-2 text-label transition-colors hover:bg-hover active:bg-active data-[state=active]:border-phosphor data-[state=active]:text-phosphor disabled:text-muted disabled:bg-elevated disabled:cursor-not-allowed", className)} />; }
export function TabsContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) { return <Primitive.Content {...props} className={cn("ui-focus py-4 text-foreground", className)} />; }
