"use client";

import { Download, SearchX } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { DataTable, type Column } from "@/components/ui/table";
import { useAction } from "@/hooks/use-action";
import type { ApiError, Params } from "@/lib/api";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Paginated } from "@/types";

/** Saves the list as a file for a spreadsheet, with the same filters as on the screen. */
export function ExportButton({ path, filename, params, label = "Export" }: { path: string; filename: string; params: Params; label?: string }) {
  const download = useAction(() => api.download(path, filename, { params }));
  return (
    <Button variant="secondary" loading={download.pending} onClick={() => void download.run()}>
      <Download aria-hidden="true" /> {label}
    </Button>
  );
}

export interface ListFilter {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
}

interface RecordListProps<T> {
  noun: string;
  list: { data: Paginated<T> | undefined; error: ApiError | undefined; isLoading: boolean; reload: () => void };
  search: string;
  searchLabel: string;
  filters: ListFilter[];
  onFilter: (patch: Record<string, string>) => void;
  onPage: (page: number) => void;
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onOpen: (row: T) => void;
  openId: string;
  /** Shown when there is nothing at all, not when filters hide everything. */
  empty: ReactNode;
}

/** Search, filters, table and pages for leads and tickets. */
export function RecordList<T>({
  noun,
  list,
  search,
  searchLabel,
  filters,
  onFilter,
  onPage,
  columns,
  rowKey,
  onOpen,
  openId,
  empty,
}: RecordListProps<T>) {
  const { data, error, isLoading, reload } = list;
  const filtered = Boolean(search) || filters.some(({ value }) => value);
  const clear = () => onFilter({ q: "", ...Object.fromEntries(filters.map(({ name }) => [name, ""])) });
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3 sm:px-5">
        <SearchInput label={searchLabel} value={search} onChange={(q) => onFilter({ q })} className="grow basis-56 md:max-w-80" />
        <div className="grid grow grid-cols-2 gap-2 sm:flex">
          {filters.map(({ name, label, value, options }) => (
            <Select
              key={name}
              aria-label={label}
              // "Status: any" says what the box filters without a separate label.
              options={options.map((option) => (option.value ? option : { ...option, label: `${label}: ${option.label.toLowerCase()}` }))}
              value={value}
              onChange={(event) => onFilter({ [name]: event.target.value })}
              className={cn("sm:min-w-44 sm:max-w-56", (filters.length < 3 || name === "assignee") && "col-span-2")}
            />
          ))}
        </div>
        {filtered && (
          <Button variant="ghost" onClick={clear}>
            Clear filters
          </Button>
        )}
      </div>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <SkeletonRows />
      ) : data.items.length === 0 ? (
        filtered || data.page > 1 ? (
          <EmptyState
            icon={<SearchX />}
            title={`No ${noun}s match`}
            action={
              <Button variant="secondary" onClick={clear}>
                Show all {noun}s
              </Button>
            }
          >
            Try other words or fewer filters.
          </EmptyState>
        ) : (
          empty
        )
      ) : (
        <DataTable
          caption={`${noun[0].toUpperCase()}${noun.slice(1)}s`}
          columns={columns}
          rows={data.items}
          rowKey={rowKey}
          onRowClick={onOpen}
          isSelected={(row) => rowKey(row) === openId}
          className={cn(isLoading && "opacity-60")}
        />
      )}
      {data && data.items.length > 0 && (
        <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={onPage} className="border-t border-line" />
      )}
    </Card>
  );
}
