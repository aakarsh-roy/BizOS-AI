"use client";

import { BookOpen, MoreHorizontal, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useSession } from "@/components/app/session";
import { StatusPill, statusOptions } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { SearchInput, Select } from "@/components/ui/input";
import { Menu, MenuItem } from "@/components/ui/menu";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { DataTable, type Column } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import type { Paginated, Source } from "@/types";
import { isWorking, ReadingProgress, SOURCE_ICONS, sourceSummary } from "./source-item";
import { SourceSheet } from "./source-sheet";

const TYPES = [
  { value: "", label: "All types" },
  { value: "website", label: "Websites" },
  { value: "file", label: "Files" },
  { value: "answer", label: "Written answers" },
];
const STATUSES = [{ value: "", label: "Any status" }, ...statusOptions("source")];

export function SourceList({ onAdd }: { onAdd: () => void }) {
  const { can } = useSession();
  const editable = can("edit_knowledge");
  const toast = useToast();
  const [filters, setFilters] = useState({ q: "", type: "", status: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Source | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [removing, setRemoving] = useState<Source | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { data, error, reload } = useApi<Paginated<Source>>("/knowledge/sources", {
    params: { page, ...filters },
    refreshInterval: (latest) => (latest?.items.some(isWorking) ? 2000 : 0),
  });
  const refresh = useAction((id: string) => api.post(`/knowledge/sources/${id}/resync`), { onSuccess: reload });
  const filtered = Object.values(filters).some(Boolean);

  const filter = (change: Partial<typeof filters>) => {
    setFilters((current) => ({ ...current, ...change }));
    setPage(1);
  };
  const askDelete = (source: Source) => {
    setRemoving(source);
    setConfirming(true);
  };

  const columns: Column<Source>[] = [
    {
      key: "title",
      header: "Name",
      cell: (source) => {
        const Icon = SOURCE_ICONS[source.type];
        return (
          <span className="flex items-start gap-3">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
            <span className="min-w-0">
              <span className="line-clamp-2 break-words">{source.title}</span>
              <span
                className={
                  source.status === "failed" ? "block font-normal text-danger" : "tnum line-clamp-1 font-normal text-muted"
                }
              >
                {source.type === "answer" && source.status === "ready" ? source.answer : sourceSummary(source)}
              </span>
              <ReadingProgress source={source} className="mt-2 w-48 max-w-full" />
            </span>
          </span>
        );
      },
    },
    { key: "status", header: "Status", width: "10rem", cell: (source) => <StatusPill kind="source" status={source.status} /> },
    {
      key: "updated",
      header: "Updated",
      width: "9rem",
      cell: (source) => (source.last_synced_at ? formatRelative(source.last_synced_at) : "Not yet"),
    },
  ];
  if (editable) {
    columns.push({
      key: "menu",
      header: "Actions",
      width: "4rem",
      align: "right",
      corner: true,
      cell: (source) => (
        <Menu
          trigger={
            <IconButton size="sm" label={`Actions for ${source.title}`}>
              <MoreHorizontal />
            </IconButton>
          }
        >
          {source.type !== "answer" && (
            <MenuItem icon={<RefreshCw />} disabled={isWorking(source)} onSelect={() => void refresh.run(source.id)}>
              {source.status === "failed" ? "Try again" : source.type === "website" ? "Refresh now" : "Read it again"}
            </MenuItem>
          )}
          <MenuItem icon={<Trash2 />} tone="danger" onSelect={() => askDelete(source)}>
            Delete
          </MenuItem>
        </Menu>
      ),
    });
  }

  return (
    <>
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-line p-3 sm:px-5">
          <SearchInput
            label="Search knowledge"
            value={filters.q}
            onChange={(q) => filter({ q })}
            className="w-full sm:w-auto sm:flex-1"
          />
          <Select
            aria-label="Type"
            options={TYPES}
            value={filters.type}
            onChange={(event) => filter({ type: event.target.value })}
            className="min-w-0 flex-1 sm:w-44 sm:flex-none"
          />
          <Select
            aria-label="Status"
            options={STATUSES}
            value={filters.status}
            onChange={(event) => filter({ status: event.target.value })}
            className="min-w-0 flex-1 sm:w-40 sm:flex-none"
          />
        </div>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <SkeletonRows />
        ) : data.items.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={<BookOpen />}
              title="Nothing matches"
              action={
                <Button variant="secondary" onClick={() => filter({ q: "", type: "", status: "" })}>
                  Clear the filters
                </Button>
              }
            >
              Try another word, or look at all types.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<BookOpen />}
              title="Your chatbot knows nothing yet"
              action={editable && <Button onClick={onAdd}>Add knowledge</Button>}
            >
              Add your website, a price list, or the answers you give every day. It can answer a minute later.
            </EmptyState>
          )
        ) : (
          <DataTable
            caption="What your chatbot knows"
            rows={data.items}
            rowKey={(source) => source.id}
            onRowClick={(source) => {
              setOpen(source);
              setSheetOpen(true);
            }}
            columns={columns}
          />
        )}
        {data && (
          <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={setPage} className="border-t border-line" />
        )}
      </Card>

      <SourceSheet
        id={sheetOpen && open ? open.id : null}
        title={open?.title ?? ""}
        onClose={() => setSheetOpen(false)}
        onChanged={reload}
        onDelete={askDelete}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={removing?.type === "answer" ? "Delete this answer?" : removing?.type === "file" ? "Delete this file?" : "Delete this website?"}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!removing) return;
          await api.delete(`/knowledge/sources/${removing.id}`);
          toast.success("Deleted from your knowledge");
          setSheetOpen(false);
          if (data?.items.length === 1 && page > 1) setPage(page - 1);
          else reload();
        }}
      >
        <strong className="font-semibold break-words text-ink">{removing?.title}</strong> is removed and your chatbot stops using it at
        once. You can&apos;t undo this, but you can add it again.
      </ConfirmDialog>
    </>
  );
}
