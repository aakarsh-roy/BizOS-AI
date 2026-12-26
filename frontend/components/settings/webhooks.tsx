"use client";

import { ListChecks, MoreHorizontal, Plus, Send, Trash2, Webhook as WebhookIcon } from "lucide-react";
import { useState } from "react";
import { Problem } from "@/components/app/problem";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Checkbox, SegmentedControl, Switch } from "@/components/ui/choice";
import { CodeBlock } from "@/components/ui/code-block";
import { ConfirmDialog, Dialog, Sheet } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Menu, MenuItem } from "@/components/ui/menu";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { formatDateTime, plural } from "@/lib/format";
import { SIGNATURE_SAMPLES, type SampleLanguage } from "@/lib/webhook-samples";
import type { Paginated, Webhook, WebhookDelivery, WebhookList } from "@/types";
import { SecretDialog } from "./secret-dialog";

const EVENTS: Record<string, string> = {
  "lead.created": "New lead",
  "ticket.created": "New ticket",
  "ticket.updated": "Ticket changed",
  "handoff.requested": "A visitor wants a person",
  "conversation.closed": "Conversation closed",
  test: "Test event",
};
const eventName = (event: string) => EVENTS[event] ?? event;

export function Webhooks({ allowed }: { allowed: boolean }) {
  const { data, error, reload } = useApi<WebhookList>("/webhooks");
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [selected, setSelected] = useState<Webhook | null>(null);
  const [view, setView] = useState<"log" | "delete" | null>(null);
  const toast = useToast();

  const show = (hook: Webhook, next: "log" | "delete") => {
    setSelected(hook);
    setView(next);
  };

  return (
    <div className="grid gap-6">
      <Panel
        title="Connected addresses"
        description="We tell these addresses when something happens."
        flush
        actions={
          allowed &&
          data &&
          data.items.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Add an address
            </Button>
          )
        }
      >
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <SkeletonRows rows={2} />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={<WebhookIcon />}
            title="Nothing connected yet"
            action={
              allowed && (
                <Button onClick={() => setAdding(true)}>
                  <Plus aria-hidden="true" /> Add an address
                </Button>
              )
            }
          >
            Connect Zapier, Make, a spreadsheet or your own system with the address it gives you.
          </EmptyState>
        ) : (
          <ul>
            {data.items.map((hook) => (
              <HookRow key={hook.id} hook={hook} onChanged={reload} onShow={(next) => show(hook, next)} />
            ))}
          </ul>
        )}
      </Panel>

      <SignatureHelp />

      <Dialog open={adding} onOpenChange={setAdding} title="Add an address" description="Choose where we send events and which ones.">
        <HookForm
          events={data?.event_types ?? []}
          onAdded={(value) => {
            setAdding(false);
            setSecret(value);
            reload();
          }}
        />
      </Dialog>
      <SecretDialog secret={secret} title="Address connected" label="Signing secret" onClose={() => setSecret(null)}>
        Give this secret to the system that receives the events. With it, the system can check that an event really came from here.
      </SecretDialog>
      <Sheet
        open={view === "log"}
        onOpenChange={() => {
          setView(null);
          // The row shows how the last event went.
          reload();
        }}
        title="Sent events"
        description={selected?.url}
      >
        {selected && <Deliveries hook={selected} />}
      </Sheet>
      <ConfirmDialog
        open={view === "delete"}
        onOpenChange={() => setView(null)}
        title="Delete this connection?"
        confirmLabel="Delete connection"
        onConfirm={async () => {
          await api.delete(`/webhooks/${selected?.id}`);
          toast.success("Connection deleted");
          reload();
        }}
      >
        <span className="break-all text-ink">{selected?.url}</span> stops receiving events at once. To only pause it, switch it off
        instead.
      </ConfirmDialog>
    </div>
  );
}

function HookRow({ hook, onChanged, onShow }: { hook: Webhook; onChanged: () => void; onShow: (view: "log" | "delete") => void }) {
  const toggle = useAction((active: boolean) => api.patch(`/webhooks/${hook.id}`, { active }), { onSuccess: onChanged });
  const test = useAction(() => api.post(`/webhooks/${hook.id}/test`), { onSuccess: () => onShow("log") });
  return (
    <li className="grid gap-3 border-b border-line px-4 py-4 last:border-0 sm:px-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold break-all">{hook.url}</p>
          <p className="mt-0.5 text-muted">{hook.events.map(eventName).join(", ")}</p>
          {hook.last_status === "failed" && <p className="mt-0.5 text-danger">The last event did not arrive.</p>}
          {hook.last_status === "delivered" && <p className="mt-0.5 text-success">The last event arrived.</p>}
        </div>
        <Menu
          trigger={
            <IconButton size="sm" label={`Actions for ${hook.url}`} className="-my-1">
              <MoreHorizontal />
            </IconButton>
          }
        >
          <MenuItem icon={<ListChecks />} onSelect={() => onShow("log")}>
            Sent events
          </MenuItem>
          <MenuItem icon={<Trash2 />} tone="danger" onSelect={() => onShow("delete")}>
            Delete
          </MenuItem>
        </Menu>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        <Switch
          label={<span className="font-medium">{hook.active ? "On" : "Off"}<span className="sr-only">: {hook.url}</span></span>}
          checked={hook.active}
          disabled={toggle.pending}
          onChange={(event) => void toggle.run(event.target.checked)}
          className="items-center"
        />
        <Button size="sm" variant="secondary" loading={test.pending} disabled={!hook.active} onClick={() => void test.run()}>
          <Send aria-hidden="true" /> Send a test
        </Button>
      </div>
    </li>
  );
}

function HookForm({ events, onAdded }: { events: string[]; onAdded: (secret: string) => void }) {
  const form = useForm({
    initial: { url: "", events: events as string[] },
    validate: (values) => ({
      url: values.url.trim() ? undefined : "Enter the address that should receive the events",
      events: values.events.length > 0 ? undefined : "Choose at least one event",
    }),
    onSubmit: async (values) => {
      const { secret } = await api.post<{ secret: string }>("/webhooks", { url: values.url.trim(), events: values.events });
      onAdded(secret);
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
      <Problem message={form.formError} limit={form.limitReached} />
      <Field
        label="Address"
        hint="The other tool shows it, often under the name “webhook URL”."
        error={form.errors.url}
        required
      >
        <Input type="url" inputMode="url" placeholder="https://hooks.zapier.com/..." maxLength={500} {...form.field("url")} />
      </Field>
      <fieldset aria-describedby={form.errors.events ? "events-error" : undefined}>
        <legend className="mb-2.5 text-sm font-semibold">Send when</legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {events.map((event) => (
            <Checkbox
              key={event}
              label={eventName(event)}
              checked={form.values.events.includes(event)}
              onChange={({ target }) =>
                form.setValue(
                  "events",
                  // Keeps the order of the list.
                  events.filter((other) => (other === event ? target.checked : form.values.events.includes(other))),
                )
              }
            />
          ))}
        </div>
        {form.errors.events && (
          <p id="events-error" role="alert" className="mt-2 text-sm text-danger">
            {form.errors.events}
          </p>
        )}
      </fieldset>
      <Button type="submit" loading={form.submitting} className="justify-self-start">
        Connect
      </Button>
    </form>
  );
}

const DELIVERY: Record<WebhookDelivery["status"], { label: string; tone: Tone }> = {
  queued: { label: "Sending", tone: "info" },
  delivered: { label: "Arrived", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Not sent", tone: "neutral" },
};

function Deliveries({ hook }: { hook: Webhook }) {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi<Paginated<WebhookDelivery>>(`/webhooks/${hook.id}/deliveries`, {
    params: { page, page_size: 20 },
    refreshInterval: (latest) => (latest?.items.some((item) => item.status === "queued") ? 1500 : 0),
  });
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <SkeletonRows />;
  if (data.items.length === 0) {
    return (
      <EmptyState icon={<Send />} title="Nothing was sent yet">
        Events appear here as soon as they happen. Send a test to try it now.
      </EmptyState>
    );
  }
  return (
    <>
      <ul className="rounded-md border border-line">
        {data.items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-4 border-b border-line px-3 py-3 text-sm last:border-0">
            <div className="min-w-0">
              <p className="font-medium">{eventName(item.event)}</p>
              <p className="tnum text-muted">
                {formatDateTime(item.created_at)}
                {item.attempts > 1 && `, ${plural(item.attempts, "attempt")}`}
              </p>
              {item.error && <p className="break-words text-danger">{item.error}</p>}
            </div>
            <Badge tone={DELIVERY[item.status].tone}>{DELIVERY[item.status].label}</Badge>
          </li>
        ))}
      </ul>
      <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={setPage} className="px-0 sm:px-0" />
    </>
  );
}

function SignatureHelp() {
  const [language, setLanguage] = useState<SampleLanguage>("node");
  return (
    <Panel title="For developers: check the signature">
      <div className="grid gap-4 text-sm">
        <p className="text-muted">
          Each event is a POST request with JSON: <code className="font-mono text-ink">id</code>,{" "}
          <code className="font-mono text-ink">type</code>, <code className="font-mono text-ink">created_at</code> and{" "}
          <code className="font-mono text-ink">data</code>. The header{" "}
          <code className="font-mono whitespace-nowrap text-ink">X-Webhook-Signature</code> proves that it came from here. It looks like{" "}
          <code className="font-mono whitespace-nowrap text-ink">t=1767225600,v1=5f2a...</code>.
          The signature is an HMAC-SHA256 of the time, a dot and the unchanged body, made with your signing secret.
        </p>
        <SegmentedControl
          legend="Programming language"
          value={language}
          onChange={setLanguage}
          options={[
            { value: "node", label: "Node.js" },
            { value: "python", label: "Python" },
            { value: "php", label: "PHP" },
          ]}
        />
        <CodeBlock label="Refuses events that are fake or older than 5 minutes" code={SIGNATURE_SAMPLES[language]} />
        <p className="text-muted">
          Answer with any 2xx status within 10 seconds. If that fails we try again, so use{" "}
          <code className="font-mono text-ink">id</code> to ignore an event you already handled.
        </p>
      </div>
    </Panel>
  );
}
