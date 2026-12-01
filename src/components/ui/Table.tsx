import type { HTMLAttributes, TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "../../lib/cn";
export type TableProps = TableHTMLAttributes<HTMLTableElement> & { responsive?: "scroll" | "list"; containerClassName?: string };
/** list mode requires data-label on every TableCell; retain real table roles on mobile. */
export function Table({ responsive = "scroll", containerClassName, className, ...props }: TableProps) { return <div tabIndex={responsive === "scroll" ? 0 : undefined} className={cn("ui-table-scroll ui-focus", containerClassName)}><table role="table" {...props} data-responsive={responsive} className={cn("ui-table bg-panel text-label", className)} /></div>; }
export function TableHeader(props: HTMLAttributes<HTMLTableSectionElement>) { return <thead role="rowgroup" {...props} />; }
export function TableBody(props: HTMLAttributes<HTMLTableSectionElement>) { return <tbody role="rowgroup" {...props} />; }
export function TableRow(props: HTMLAttributes<HTMLTableRowElement>) { return <tr role="row" {...props} />; }
export function TableHead(props: ThHTMLAttributes<HTMLTableCellElement>) { return <th role="columnheader" scope="col" {...props} />; }
export function TableCell(props: TdHTMLAttributes<HTMLTableCellElement> & { "data-label"?: string }) { return <td role="cell" {...props} />; }
export function TableCaption(props: HTMLAttributes<HTMLTableCaptionElement>) { return <caption {...props} />; }
