"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: "right";
  /** CSS width for wide screens, such as "8rem". */
  width?: string;
  /** Leaves the column out on narrow screens, where rows are stacked. */
  hideWhenStacked?: boolean;
  /** Puts the cell in the top right corner when stacked. For a row's menu. */
  corner?: boolean;
}

interface DataTableProps<T> {
  /** Says what the table lists. Read by screen readers. */
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Makes the first column a link that covers the whole row. */
  rowHref?: (row: T) => string;
  /** Makes the first column a button that covers the whole row. */
  onRowClick?: (row: T) => void;
  isSelected?: (row: T) => boolean;
  className?: string;
}

/*
  The first column is the row's title. Below 40rem of available width each row
  becomes a small stacked card. Roles are explicit because changing `display`
  removes table semantics in some browsers.
*/
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  rowHref,
  onRowClick,
  isSelected,
  className,
}: DataTableProps<T>) {
  const interactive = Boolean(rowHref || onRowClick);
  const cover =
    "font-semibold text-ink after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus";

  return (
    <div className={cn("@container min-w-0", className)}>
      <table role="table" className="block w-full text-left text-sm @min-[40rem]:table">
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup" className="sr-only @min-[40rem]:not-sr-only @min-[40rem]:table-header-group">
          <tr role="row">
            {columns.map((column) => (
              <th
                key={column.key}
                role="columnheader"
                scope="col"
                style={{ width: column.width }}
                className={cn(
                  "border-b border-line px-3 py-2.5 text-sm font-medium whitespace-nowrap text-muted first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5",
                  column.align === "right" && "text-right",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block @min-[40rem]:table-row-group">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              role="row"
              aria-selected={isSelected?.(row) || undefined}
              className={cn(
                "relative grid gap-1.5 border-b border-line px-4 py-3.5 last:border-b-0 @min-[40rem]:table-row @min-[40rem]:p-0",
                interactive && "hover:bg-hover",
                isSelected?.(row) && "bg-primary-soft",
              )}
            >
              {columns.map((column, index) => (
                <td
                  key={column.key}
                  role="cell"
                  className={cn(
                    "min-w-0 align-middle @min-[40rem]:table-cell @min-[40rem]:border-b @min-[40rem]:border-line @min-[40rem]:px-3 @min-[40rem]:py-3 @min-[40rem]:first:pl-5 @min-[40rem]:last:pr-5 @min-[40rem]:in-[tr:last-child]:border-b-0",
                    index > 0 && "flex items-center justify-between gap-4 text-muted",
                    index === 0 && columns.some((other) => other.corner) && "pr-10",
                    column.corner && "absolute top-2 right-3 @min-[40rem]:static",
                    column.hideWhenStacked && "hidden",
                    column.align === "right" && "@min-[40rem]:text-right",
                  )}
                >
                  {index === 0 ? (
                    rowHref ? (
                      <Link href={rowHref(row)} className={cover}>
                        {column.cell(row)}
                      </Link>
                    ) : onRowClick ? (
                      <button type="button" onClick={() => onRowClick(row)} className={cn("text-left", cover)}>
                        {column.cell(row)}
                      </button>
                    ) : (
                      <span className="font-semibold text-ink">{column.cell(row)}</span>
                    )
                  ) : (
                    <>
                      <span
                        aria-hidden="true"
                        className={cn("shrink-0 @min-[40rem]:hidden", column.corner && "hidden")}
                      >
                        {column.header}
                      </span>
                      {/* Buttons inside a cell sit above the row-wide link. */}
                      <span className="min-w-0 [&_a]:relative [&_a]:z-10 [&_button]:relative [&_button]:z-10">
                        {column.cell(row)}
                      </span>
                    </>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
