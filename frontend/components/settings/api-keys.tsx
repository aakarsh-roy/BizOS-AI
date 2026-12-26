"use client";

import { KeyRound, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Problem } from "@/components/app/problem";
import { Button, IconButton } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/choice";
import { CodeBlock } from "@/components/ui/code-block";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/hooks/use-api";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { formatDate, formatRelative } from "@/lib/format";
import type { ApiKey } from "@/types";
import { SecretDialog } from "./secret-dialog";

export function ApiKeys({ allowed }: { allowed: boolean }) {
  const toast = useToast();
  const { data, error, reload } = useApi<{ items: ApiKey[] }>("/api-keys");
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [selected, setSelected] = useState<ApiKey | null>(null);
  const [deleting, setDeleting] = useState(false);
  const addButton = (
    <Button onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" /> Create a key
    </Button>
  );

  return (
    <div className="grid gap-6">
      <Panel
        title="API keys"
        description="A key lets your own software ask the chatbot and work with leads and tickets."
        flush
        actions={
          allowed &&
          data &&
          data.items.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Create a key
            </Button>
          )
        }
      >
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <SkeletonRows rows={2} />
        ) : data.items.length === 0 ? (
          <EmptyState icon={<KeyRound />} title="No keys yet" action={allowed && addButton}>
            You only need a key if a developer connects your own software.
          </EmptyState>
        ) : (
          <DataTable
            caption="API keys"
            rows={data.items}
            rowKey={(key) => key.id}
            columns={[
              {
                key: "name",
                header: "Name",
                cell: (key) => (
                  <>
                    <span className="block break-words">{key.name}</span>
                    <span className="block font-mono text-xs font-normal text-muted">{key.prefix}...</span>
                  </>
                ),
              },
              { key: "created", header: "Created", width: "8rem", cell: (key) => formatDate(key.created_at) },
              {
                key: "used",
                header: "Last used",
                width: "9rem",
                cell: (key) => (key.last_used_at ? formatRelative(key.last_used_at) : "Never"),
              },
              {
                key: "delete",
                header: "Actions",
                width: "4rem",
                align: "right",
                corner: true,
                cell: (key) => (
                  <IconButton
                    size="sm"
                    label={`Delete the key ${key.name}`}
                    onClick={() => {
                      setSelected(key);
                      setDeleting(true);
                    }}
                  >
                    <Trash2 />
                  </IconButton>
                ),
              },
            ]}
          />
        )}
      </Panel>

      <Reference />

      <Dialog open={adding} onOpenChange={setAdding} title="Create a key">
        <KeyForm
          onAdded={(key) => {
            setAdding(false);
            setSecret(key);
            reload();
          }}
        />
      </Dialog>
      <SecretDialog secret={secret} title="Key created" label="API key" onClose={() => setSecret(null)}>
        Whoever has this key can read your leads and tickets. Keep it on your server and never put it in a web page.
      </SecretDialog>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete the key ${selected?.name ?? ""}?`}
        confirmLabel="Delete key"
        onConfirm={async () => {
          await api.delete(`/api-keys/${selected?.id}`);
          toast.success("Key deleted");
          reload();
        }}
      >
        Software that uses this key stops working at once. This can&apos;t be undone.
      </ConfirmDialog>
    </div>
  );
}

function KeyForm({ onAdded }: { onAdded: (key: string) => void }) {
  const form = useForm({
    initial: { name: "" },
    validate: ({ name }) => ({ name: name.trim() ? undefined : "Give the key a name" }),
    onSubmit: async ({ name }) => {
      const { key } = await api.post<{ key: string }>("/api-keys", { name: name.trim() });
      onAdded(key);
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
      <Problem message={form.formError} limit={form.limitReached} />
      <Field label="Name" hint="Say what uses it, so you know later which key to delete." error={form.errors.name} required>
        <Input placeholder="Shop software" maxLength={80} {...form.field("name")} />
      </Field>
      <Button type="submit" loading={form.submitting} className="justify-self-start">
        Create key
      </Button>
    </form>
  );
}

type Call = "answers" | "leads" | "tickets";

function samples(origin: string): Record<Call, { text: string; code: string; label: string }[]> {
  const auth = `-H "Authorization: Bearer YOUR_KEY"`;
  const json = `-H "Content-Type: application/json"`;
  return {
    answers: [
      {
        text: "Asks one question. Returns answer, answered (false when it is not in your knowledge) and sources. It counts as one AI reply and is not saved as a conversation.",
        label: "POST /api/v1/answers",
        code: `curl ${origin}/api/v1/answers \\\n  ${auth} \\\n  ${json} \\\n  -d '{"question": "Do you deliver on Sundays?"}'`,
      },
    ],
    leads: [
      {
        text: "Lists leads, newest first, as items, total, page and page_size (up to 100).",
        label: "GET /api/v1/leads",
        code: `curl "${origin}/api/v1/leads?page=1&page_size=25" \\\n  ${auth}`,
      },
      {
        text: "Adds a lead. Name and email are required, phone and interest are optional.",
        label: "POST /api/v1/leads",
        code: `curl ${origin}/api/v1/leads \\\n  ${auth} \\\n  ${json} \\\n  -d '{"name": "Asha", "email": "asha@example.com", "interest": "Bulk order"}'`,
      },
    ],
    tickets: [
      {
        text: "Lists tickets, newest first, in the same form as leads.",
        label: "GET /api/v1/tickets",
        code: `curl "${origin}/api/v1/tickets?page=1&page_size=25" \\\n  ${auth}`,
      },
      {
        text: "Adds a ticket. Title and description are required, name and email are optional.",
        label: "POST /api/v1/tickets",
        code: `curl ${origin}/api/v1/tickets \\\n  ${auth} \\\n  ${json} \\\n  -d '{"title": "Order 1042 is late", "description": "Expected on Monday.", "email": "asha@example.com"}'`,
      },
    ],
  };
}

function Reference() {
  const [call, setCall] = useState<Call>("answers");
  return (
    <Panel title="For developers: how to use a key">
      <div className="grid gap-5 text-sm">
        <SegmentedControl
          legend="What to look up"
          value={call}
          onChange={setCall}
          options={[
            { value: "answers", label: "Answers" },
            { value: "leads", label: "Leads" },
            { value: "tickets", label: "Tickets" },
          ]}
        />
        {samples(window.location.origin)[call].map((sample) => (
          <div key={sample.label} className="grid gap-2">
            <p className="text-muted">{sample.text}</p>
            <CodeBlock label={sample.label} code={sample.code} />
          </div>
        ))}
        <p className="text-muted">
          Up to 120 requests a minute. Errors come as <code className="font-mono text-ink">{`{"error": {"code", "message"}}`}</code>:
          401 for a wrong key, 402 when the monthly AI replies are used up, 422 for a missing field and 429 when you are too fast.
        </p>
      </div>
    </Panel>
  );
}
