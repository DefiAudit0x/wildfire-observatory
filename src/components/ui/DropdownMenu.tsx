import * as Primitive from "@radix-ui/react-dropdown-menu";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";
export interface DropdownMenuProps extends ComponentProps<typeof Primitive.Root> { trigger: ReactNode; label: string; children: ReactNode }
export function DropdownMenu({ trigger, label, children, dir, ...props }: DropdownMenuProps) { return <Primitive.Root modal={false} {...props} dir={dir}><Primitive.Trigger asChild>{trigger}</Primitive.Trigger><Primitive.Portal><Primitive.Content aria-label={label} sideOffset={8} className="ui-floating ui-surface min-w-40">{children}</Primitive.Content></Primitive.Portal></Primitive.Root>; }
export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof Primitive.Item>) { return <Primitive.Item {...props} className={cn("ui-focus cursor-pointer rounded-control px-3 py-2 text-label outline-none data-[highlighted]:bg-slate-800 data-[disabled]:opacity-60", className)} />; }
export const DropdownMenuSeparator = Primitive.Separator;
export const DropdownMenuLabel = Primitive.Label;
