"use client";

import { Plus, Ticket as TicketIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { statusOptions, StatusPill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/hooks/use-api";
import { useForm } from "@/hooks/use-form";
import { useAssigneeFilter, useAssigneeOptions } from "@/hooks/use-team";
import { useUrlState } from "@/hooks/use-url-state";
import { api } from "@/lib/api";
import { TICKETS_URL } from "@/lib/records";
import { checkEmail } from "@/lib/validate";
import type { Paginated, Ticket, TicketPriority } from "@/types";
import { Assigned, When } from "./leads";
import { Notes } from "./notes";
import { ExportButton, RecordList } from "./record-list";
import { RecordSheet } from "./record-sheet";
import { useRecord } from "./use-record";

const ANY = { value: "", label: "Any" };

export function Tickets() {
  const [{ id, page, ...filters }, setState] = useUrlState(TICKETS_URL);
  const list = useApi<Paginated<Ticket>>("/tickets", { params: { ...filters, page } });
  const [adding, setAdding] = useState(false);
  const assignees = useAssigneeFilter();
  const toast = useToast();

  return (
    <>
      <PageHeader
        title="Tickets"
        description="Problems and requests that need follow-up."
        actions={
          <>
            <ExportButton path="/tickets/export.csv" filename="tickets.csv" params={filters} />
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Add ticket
            </Button>
          </>
        }
      />
      <RecordList
        noun="ticket"
        list={list}
        search={filters.q}
        searchLabel="Search tickets"
        filters={[
          { name: "status", label: "Status", value: filters.status, options: [ANY, ...statusOptions("ticket")] },
          { name: "priority", label: "Priority", value: filters.priority, options: [ANY, ...statusOptions("priority")] },
          { name: "assignee", label: "Assigned to", value: filters.assignee, options: assignees },
        ]}
        onFilter={(patch) => setState({ ...patch, page: "" })}
        onPage={(next) => setState({ page: String(next) })}
        rowKey={(ticket) => ticket.id}
        openId={id}
        onOpen={(ticket) => setState({ id: ticket.id }, { push: true })}
        columns={[
          {
            key: "title",
            header: "Ticket",
            width: "45%",
            cell: (ticket) => (
              <>
                <span className="block text-xs font-medium break-words text-muted">
                  {[ticket.reference, ticket.requester.name ?? ticket.requester.email].filter(Boolean).join(" from ")}
                </span>
                <span className="line-clamp-2">{ticket.title}</span>
              </>
            ),
          },
          { key: "priority", header: "Priority", cell: (ticket) => <StatusPill kind="priority" status={ticket.priority} /> },
          { key: "status", header: "Status", cell: (ticket) => <StatusPill kind="ticket" status={ticket.status} /> },
          { key: "assignee", header: "Assigned to", cell: (ticket) => <Assigned name={ticket.assignee?.name} /> },
          { key: "created", header: "Opened", align: "right", cell: (ticket) => <When iso={ticket.created_at} /> },
        ]}
        empty={
          <EmptyState
            icon={<TicketIcon />}
            title="No tickets yet"
            action={
              <Button variant="secondary" onClick={() => setAdding(true)}>
                Add a ticket yourself
              </Button>
            }
          >
            When a visitor reports a problem in the chat, the chatbot opens a ticket here.
          </EmptyState>
        }
      />
      <Dialog open={adding} onOpenChange={setAdding} title="Add ticket">
        <NewTicket
          onCancel={() => setAdding(false)}
          onAdded={(ticket) => {
            setAdding(false);
            toast.success(`Ticket ${ticket.reference} added`);
            list.reload();
            setState({ id: ticket.id }, { push: true });
          }}
        />
      </Dialog>
      {id && <TicketSheet key={id} id={id} onChanged={list.reload} onClose={() => setState({ id: "" })} />}
    </>
  );
}

const checkTicket = ({ title, description }: { title: string; description: string }) => ({
  title: title.trim().length >= 2 ? undefined : "Say in a few words what this is about",
  description: description.trim().length >= 2 ? undefined : "Describe the problem or request",
});

function NewTicket({ onAdded, onCancel }: { onAdded: (ticket: Ticket) => void; onCancel: () => void }) {
  const assignees = useAssigneeOptions(null);
  const form = useForm({
    initial: {
      title: "",
      description: "",
      priority: "medium" as TicketPriority,
      assignee_id: "",
      requester_name: "",
      requester_email: "",
    },
    validate: (values) => ({
      ...checkTicket(values),
      requester_email: values.requester_email.trim() ? checkEmail(values.requester_email) : undefined,
    }),
    onSubmit: async (values) => {
      const { ticket } = await api.post<{ ticket: Ticket }>("/tickets", {
        title: values.title.trim(),
        description: values.description.trim(),
        priority: values.priority,
        assignee_id: values.assignee_id || null,
        requester_name: values.requester_name.trim() || null,
        requester_email: values.requester_email.trim() || null,
      });
      onAdded(ticket);
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
      {form.formError && <Notice tone="danger">{form.formError}</Notice>}
      <Field label="Title" error={form.errors.title} required>
        <Input maxLength={200} {...form.field("title")} />
      </Field>
      <Field label="Details" error={form.errors.description} required>
        <Textarea rows={4} maxLength={5000} {...form.field("description")} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Priority">
          <Select options={statusOptions("priority")} {...form.field("priority")} />
        </Field>
        <Field label="Assigned to" error={form.errors.assignee_id}>
          <Select options={assignees} {...form.field("assignee_id")} />
        </Field>
        <Field label="Customer's name" error={form.errors.requester_name} optional>
          <Input maxLength={120} autoComplete="off" {...form.field("requester_name")} />
        </Field>
        <Field label="Customer's email" error={form.errors.requester_email} optional>
          <Input type="email" autoComplete="off" {...form.field("requester_email")} />
        </Field>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={form.submitting}>
          Add ticket
        </Button>
      </div>
    </form>
  );
}

function TicketSheet({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const { record: ticket, error, reload, patch, save, addNote } = useRecord<Ticket>("ticket", id, onChanged);
  // A ref and not state: closing right after the last key must already see it.
  const dirty = useRef(false);
  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  const assignees = useAssigneeOptions(ticket?.assignee ?? null);
  return (
    <RecordSheet
      noun="ticket"
      title={ticket ? `${ticket.reference}: ${ticket.title}` : ""}
      record={ticket}
      error={error}
      isDirty={() => dirty.current}
      onRetry={reload}
      onDelete={() => api.delete(`/tickets/${id}`)}
      onClose={(deleted) => {
        if (deleted) onChanged();
        onClose();
      }}
    >
      {ticket && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status">
              <Select
                options={statusOptions("ticket")}
                value={ticket.status}
                disabled={save.pending}
                onChange={(event) => void save.run({ status: event.target.value })}
              />
            </Field>
            <Field label="Priority">
              <Select
                options={statusOptions("priority")}
                value={ticket.priority}
                disabled={save.pending}
                onChange={(event) => void save.run({ priority: event.target.value })}
              />
            </Field>
            <Field label="Assigned to" className="sm:col-span-2">
              <Select
                options={assignees}
                value={ticket.assignee?.id ?? ""}
                disabled={save.pending}
                onChange={(event) => void save.run({ assignee_id: event.target.value || null })}
              />
            </Field>
          </div>
          <section className="text-sm">
            <h3 className="text-base font-semibold">Customer</h3>
            {ticket.requester.name && <p className="mt-1.5">{ticket.requester.name}</p>}
            {ticket.requester.email && (
              <a href={`mailto:${ticket.requester.email}`} className="mt-1 inline-block font-medium break-all text-primary-text underline underline-offset-2">
                {ticket.requester.email}
              </a>
            )}
            {!ticket.requester.name && !ticket.requester.email && <p className="mt-1.5 text-muted">No contact details were left.</p>}
          </section>
          <EditTicket ticket={ticket} onSave={patch} onDirty={setDirty} />
          <Notes notes={ticket.notes} onAdd={addNote} />
        </>
      )}
    </RecordSheet>
  );
}

function EditTicket({ ticket, onSave, onDirty }: { ticket: Ticket; onSave: (changes: Record<string, unknown>) => Promise<void>; onDirty: (dirty: boolean) => void }) {
  const toast = useToast();
  const form = useForm({
    initial: { title: ticket.title, description: ticket.description },
    validate: checkTicket,
    onSubmit: async ({ title, description }) => {
      await onSave({ title: title.trim(), description: description.trim() });
      toast.success("Ticket saved");
    },
  });
  const changed = form.values.title.trim() !== ticket.title.trim() || form.values.description.trim() !== ticket.description.trim();
  useEffect(() => onDirty(changed), [changed, onDirty]);
  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-4">
      <h3 className="text-base font-semibold">Details</h3>
      {form.formError && <Notice tone="danger">{form.formError}</Notice>}
      <Field label="Title" error={form.errors.title} required>
        <Input maxLength={200} {...form.field("title")} />
      </Field>
      <Field label="What happened" error={form.errors.description} required>
        <Textarea rows={5} maxLength={5000} {...form.field("description")} />
      </Field>
      <Button type="submit" size="sm" loading={form.submitting} disabled={!changed} className="justify-self-start">
        Save details
      </Button>
    </form>
  );
}
