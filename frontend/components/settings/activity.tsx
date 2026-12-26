"use client";

import { History } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { formatDateTime } from "@/lib/format";
import type { AuditEntry, Paginated } from "@/types";

export function ActivitySettings() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi<Paginated<AuditEntry>>("/audit-log", { params: { page } });
  return (
    <>
      <PageHeader title="Activity" description="Changes to settings, knowledge and the team, newest first." />
      <Card>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <SkeletonRows rows={8} />
        ) : data.items.length === 0 ? (
          <EmptyState icon={<History />} title="Nothing changed yet">
            When someone on your team changes something, you can see who and when here.
          </EmptyState>
        ) : (
          <DataTable
            caption="Activity"
            rows={data.items}
            rowKey={(entry) => entry.id}
            columns={[
              {
                key: "summary",
                header: "What",
                cell: (entry) => (
                  <>
                    <span className="block font-medium break-words">{entry.summary}</span>
                    {/* One line on phones instead of a labelled row for each fact. */}
                    <span className="block font-normal text-muted @min-[40rem]:hidden">
                      {entry.actor}, {formatDateTime(entry.created_at)}
                    </span>
                  </>
                ),
              },
              { key: "actor", header: "Who", width: "11rem", hideWhenStacked: true, cell: (entry) => entry.actor },
              { key: "when", header: "When", width: "12rem", hideWhenStacked: true, cell: (entry) => formatDateTime(entry.created_at) },
            ]}
          />
        )}
        {data && (
          <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={setPage} className="border-t border-line" />
        )}
      </Card>
    </>
  );
}
