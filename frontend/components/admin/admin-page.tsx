"use client";

import { Building2 } from "lucide-react";
import { useState } from "react";
import { NoAccess } from "@/components/app/no-access";
import { useSession } from "@/components/app/session";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { SearchInput, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { formatDate, formatNumber, formatRelative } from "@/lib/format";
import type { AdminWorkspace, AdminWorkspaceList } from "@/types";

export function AdminPage() {
  const { user } = useSession();
  return (
    <>
      <PageHeader title="Clients" description="Every workspace in this installation. Only operators see this page." />
      {user.is_superadmin ? <Clients /> : <NoAccess>This page is for the person who runs this installation.</NoAccess>}
    </>
  );
}

const cost = (usd: number) => (usd > 0 && usd < 0.01 ? "under $0.01" : `$${usd.toFixed(2)}`);

function Clients() {
  const { workspace: own, reload: reloadSession } = useSession();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [change, setChange] = useState<{ client: AdminWorkspace; plan: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { data, error, reload } = useApi<AdminWorkspaceList>("/admin/workspaces", { params: { q, page } });
  const planName = (id: string) => data?.plans.find((plan) => plan.id === id)?.name ?? id;

  return (
    <Card>
      <div className="border-b border-line p-3 sm:px-5">
        <SearchInput
          label="Search by business name"
          value={q}
          onChange={(text) => {
            setQ(text);
            setPage(1);
          }}
          className="max-w-md"
        />
      </div>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <SkeletonRows />
      ) : data.items.length === 0 ? (
        <EmptyState icon={<Building2 />} title={q ? "No client matches" : "No clients yet"}>
          {q ? "Try a part of the business name." : "Businesses appear here after they sign up."}
        </EmptyState>
      ) : (
        <DataTable
          caption="Client workspaces"
          rows={data.items}
          rowKey={(client) => client.id}
          columns={[
            {
              key: "name",
              header: "Business",
              cell: (client) => (
                <>
                  <span className="flex flex-wrap items-center gap-2">
                    {client.name}
                    {client.is_demo && <Badge>Demo</Badge>}
                  </span>
                  <span className="block font-normal break-all text-muted">{client.owner?.email ?? "No owner"}</span>
                  <span className="block font-normal text-muted">Since {formatDate(client.created_at)}</span>
                </>
              ),
            },
            {
              key: "plan",
              header: "Plan",
              width: "10rem",
              cell: (client) => (
                <Select
                  aria-label={`Plan of ${client.name}`}
                  options={data.plans.map((plan) => ({ value: plan.id, label: plan.name }))}
                  value={client.plan}
                  onChange={(event) => {
                    setChange({ client, plan: event.target.value });
                    setConfirming(true);
                  }}
                  className="w-36"
                />
              ),
            },
            {
              key: "usage",
              header: "This month",
              cell: (client) => (
                <span className="tnum">
                  {formatNumber(client.ai_replies)} AI replies
                  <span className="block">Cost about {cost(client.estimated_cost_usd)}</span>
                </span>
              ),
            },
            { key: "chats", header: "All chats", align: "right", cell: (client) => formatNumber(client.conversations) },
            {
              key: "seen",
              header: "Chat last seen",
              align: "right",
              cell: (client) => (client.last_seen_at ? formatRelative(client.last_seen_at) : "Never"),
            },
          ]}
        />
      )}
      {data && (
        <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={setPage} className="border-t border-line" />
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Change the plan?"
        confirmLabel="Change plan"
        tone="primary"
        onConfirm={async () => {
          if (!change) return;
          await api.patch(`/admin/workspaces/${change.client.id}`, { plan: change.plan });
          toast.success(`${change.client.name} is now on ${planName(change.plan)}`);
          reload();
          if (change.client.id === own.id) reloadSession();
        }}
      >
        {change && (
          <>
            <strong className="font-semibold text-ink">{change.client.name}</strong> moves from {planName(change.client.plan)} to{" "}
            {planName(change.plan)} at once. A payment they already have is not changed.
          </>
        )}
      </ConfirmDialog>
    </Card>
  );
}
