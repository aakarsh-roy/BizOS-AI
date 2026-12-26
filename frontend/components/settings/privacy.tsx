"use client";

import { Download, MoreHorizontal, Trash2, UserSearch } from "lucide-react";
import { useState } from "react";
import { useSession } from "@/components/app/session";
import { Button, IconButton } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { SearchInput, Select } from "@/components/ui/input";
import { Menu, MenuItem } from "@/components/ui/menu";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { formatRelative, plural } from "@/lib/format";
import type { Paginated, PrivacyVisitor } from "@/types";

export function PrivacySettings() {
  return (
    <>
      <PageHeader title="Privacy" description="How long you keep chats, and what you store about one person." />
      <div className="grid gap-6">
        <Retention />
        <Visitors />
      </div>
    </>
  );
}

const PERIODS = [
  { value: "30", label: "30 days" },
  { value: "90", label: "3 months" },
  { value: "180", label: "6 months" },
  { value: "365", label: "1 year" },
  { value: "730", label: "2 years" },
];

function Retention() {
  const { workspace, reload } = useSession();
  const toast = useToast();
  const saved = workspace.retention_days === null ? "" : String(workspace.retention_days);
  const [value, setValue] = useState(saved);
  const [confirming, setConfirming] = useState(false);
  const known = !saved || PERIODS.some((period) => period.value === saved);
  const options = [
    { value: "", label: "Keep until I delete them" },
    ...PERIODS,
    ...(known ? [] : [{ value: saved, label: `${saved} days` }]),
  ];
  const label = options.find((option) => option.value === value)?.label;

  const store = async () => {
    await api.patch("/workspace", { retention_days: value ? Number(value) : null });
    toast.success("Saved");
    reload();
  };
  const keepForever = useAction(store);
  // Only a shorter period removes something.
  const removes = value !== "" && (saved === "" || Number(value) < Number(saved));

  return (
    <Panel title="Delete old conversations">
      <div className="grid gap-5">
        <Field
          label="Keep conversations for"
          hint="Counted from the last message. Leads and tickets stay until you delete them."
          className="max-w-sm"
        >
          <Select options={options} value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>
        <Button
          loading={keepForever.pending}
          disabled={value === saved}
          onClick={() => (removes ? setConfirming(true) : void keepForever.run())}
          className="justify-self-start"
        >
          Save
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete old conversations automatically?"
        confirmLabel="Delete old conversations"
        onConfirm={store}
      >
        Conversations without a new message for {label} are deleted, starting with the ones you already have. This can&apos;t be undone.
      </ConfirmDialog>
    </Panel>
  );
}

function Visitors() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<PrivacyVisitor | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { data, error, reload } = useApi<Paginated<PrivacyVisitor>>("/privacy/visitors", { params: { q, page, page_size: 10 } });
  const save = useAction((id: string) => api.download(`/privacy/visitors/${encodeURIComponent(id)}/export`, "visitor-data.json"), {
    success: "Download started",
  });

  return (
    <Panel
      title="Data of one visitor"
      description="When someone asks what you store about them, or wants it deleted."
      flush
    >
      <div className="border-b border-line p-3 sm:px-5">
        <SearchInput
          label="Search by name or email"
          value={q}
          onChange={(text) => {
            setQ(text);
            setPage(1);
          }}
        />
      </div>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <SkeletonRows />
      ) : data.items.length === 0 ? (
        <EmptyState icon={<UserSearch />} title={q ? "No visitor matches" : "No visitors yet"}>
          {q
            ? "Visitors can only be found if they gave a name or email in the chat."
            : "People appear here after their first message in the chat."}
        </EmptyState>
      ) : (
        <DataTable
          caption="Visitors"
          rows={data.items}
          rowKey={(visitor) => visitor.visitor_id}
          columns={[
            {
              key: "name",
              header: "Visitor",
              cell: (visitor) => (
                <>
                  <span className="block">{visitor.name ?? visitor.email ?? "No name given"}</span>
                  {visitor.name && visitor.email && <span className="block font-normal break-all text-muted">{visitor.email}</span>}
                </>
              ),
            },
            {
              key: "stored",
              header: "Stored",
              cell: (visitor) =>
                [
                  plural(visitor.conversations, "chat"),
                  visitor.leads > 0 && plural(visitor.leads, "lead"),
                  visitor.tickets > 0 && plural(visitor.tickets, "ticket"),
                ]
                  .filter(Boolean)
                  .join(", "),
            },
            {
              key: "seen",
              header: "Last seen",
              width: "8rem",
              cell: (visitor) => (visitor.last_seen_at ? formatRelative(visitor.last_seen_at) : "Unknown"),
            },
            {
              key: "menu",
              header: "Actions",
              width: "4rem",
              align: "right",
              corner: true,
              cell: (visitor) => (
                <Menu
                  trigger={
                    <IconButton size="sm" label={`Actions for ${visitor.name ?? visitor.email ?? "this visitor"}`}>
                      <MoreHorizontal />
                    </IconButton>
                  }
                >
                  <MenuItem icon={<Download />} onSelect={() => void save.run(visitor.visitor_id)}>
                    Download their data
                  </MenuItem>
                  <MenuItem
                    icon={<Trash2 />}
                    tone="danger"
                    onSelect={() => {
                      setSelected(visitor);
                      setConfirming(true);
                    }}
                  >
                    Delete their data
                  </MenuItem>
                </Menu>
              ),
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
        title="Delete this visitor's data?"
        confirmLabel="Delete their data"
        onConfirm={async () => {
          await api.delete(`/privacy/visitors/${encodeURIComponent(selected?.visitor_id ?? "")}`);
          toast.success("The visitor's data was deleted");
          if (data?.items.length === 1 && page > 1) setPage(page - 1);
          else reload();
        }}
      >
        This deletes every conversation, lead and ticket of{" "}
        <strong className="font-semibold text-ink">{selected?.name ?? selected?.email ?? "this visitor"}</strong>
        {selected?.email && ", including leads and tickets with the same email address"}. It can&apos;t be undone.
      </ConfirmDialog>
    </Panel>
  );
}
