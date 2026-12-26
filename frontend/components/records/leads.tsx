"use client";

import { Plus, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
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
import { formatDateTime, formatRelative } from "@/lib/format";
import { LEADS_URL } from "@/lib/records";
import { checkEmail } from "@/lib/validate";
import type { Lead, Paginated } from "@/types";
import { Notes } from "./notes";
import { ExportButton, RecordList } from "./record-list";
import { RecordSheet } from "./record-sheet";
import { useRecord } from "./use-record";

const ANY = { value: "", label: "Any" };

export function Leads() {
  const [{ id, page, ...filters }, setState] = useUrlState(LEADS_URL);
  const list = useApi<Paginated<Lead>>("/leads", { params: { ...filters, page } });
  const [adding, setAdding] = useState(false);
  const assignees = useAssigneeFilter();
  const toast = useToast();

  return (
    <>
      <PageHeader
        title="Leads"
        description="People who left their contact details."
        actions={
          <>
            <ExportButton path="/leads/export.csv" filename="leads.csv" params={filters} />
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Add lead
            </Button>
          </>
        }
      />
      <RecordList
        noun="lead"
        list={list}
        search={filters.q}
        searchLabel="Search leads"
        filters={[
          { name: "status", label: "Status", value: filters.status, options: [ANY, ...statusOptions("lead")] },
          { name: "assignee", label: "Assigned to", value: filters.assignee, options: assignees },
        ]}
        onFilter={(patch) => setState({ ...patch, page: "" })}
        onPage={(next) => setState({ page: String(next) })}
        rowKey={(lead) => lead.id}
        openId={id}
        onOpen={(lead) => setState({ id: lead.id }, { push: true })}
        columns={[
          { key: "name", header: "Name", cell: (lead) => lead.name },
          {
            key: "contact",
            header: "Contact",
            width: "13rem",
            cell: (lead) => (
              <span className="grid max-sm:text-right">
                <span className="max-w-60 truncate">{lead.email}</span>
                {lead.phone && <span>{lead.phone}</span>}
              </span>
            ),
          },
          {
            key: "interest",
            header: "Interested in",
            hideWhenStacked: true,
            cell: (lead) => <span className="line-clamp-2">{lead.interest ?? "–"}</span>,
          },
          { key: "status", header: "Status", cell: (lead) => <StatusPill kind="lead" status={lead.status} /> },
          { key: "assignee", header: "Assigned to", cell: (lead) => <Assigned name={lead.assignee?.name} /> },
          { key: "created", header: "Received", align: "right", cell: (lead) => <When iso={lead.created_at} /> },
        ]}
        empty={
          <EmptyState icon={<Users />} title="No leads yet" action={<Button variant="secondary" onClick={() => setAdding(true)}>Add a lead yourself</Button>}>
            When a visitor leaves a name and an email address in the chat, they appear here.
          </EmptyState>
        }
      />
      <Dialog open={adding} onOpenChange={setAdding} title="Add lead">
        <NewLead
          onCancel={() => setAdding(false)}
          onAdded={(lead) => {
            setAdding(false);
            // One lead per email address: the server adds new details to the existing one.
            const known = lead.created_at !== lead.updated_at;
            toast.success(known ? `${lead.name} was already in your leads. The new details were added.` : "Lead added");
            list.reload();
            setState({ id: lead.id }, { push: true });
          }}
        />
      </Dialog>
      {id && <LeadSheet key={id} id={id} onChanged={list.reload} onClose={() => setState({ id: "" })} />}
    </>
  );
}

export function Assigned({ name }: { name: string | undefined }) {
  if (!name) return <span className="text-subtle">Nobody</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <Avatar name={name} size="sm" className="max-lg:hidden" />
      {name}
    </span>
  );
}

export function When({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className="whitespace-nowrap">
      {formatRelative(iso)}
    </time>
  );
}

const checkLead = ({ name, email }: { name: string; email: string }) => ({
  name: name.trim() ? undefined : "Enter a name",
  email: email.trim() ? checkEmail(email) : "Enter an email address",
});

function NewLead({ onAdded, onCancel }: { onAdded: (lead: Lead) => void; onCancel: () => void }) {
  const form = useForm({
    initial: { name: "", email: "", phone: "", interest: "" },
    validate: checkLead,
    onSubmit: async ({ name, email, phone, interest }) => {
      const { lead } = await api.post<{ lead: Lead }>("/leads", {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || null,
        interest: interest.trim() || null,
      });
      onAdded(lead);
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
      {form.formError && <Notice tone="danger">{form.formError}</Notice>}
      <LeadFields form={form} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={form.submitting}>
          Add lead
        </Button>
      </div>
    </form>
  );
}

type LeadForm = ReturnType<typeof useForm<{ name: string; email: string; phone: string; interest: string }>>;

function LeadFields({ form }: { form: LeadForm }) {
  return (
    <>
      <Field label="Name" error={form.errors.name} required>
        <Input maxLength={120} autoComplete="off" {...form.field("name")} />
      </Field>
      <Field label="Email" error={form.errors.email} required>
        <Input type="email" autoComplete="off" {...form.field("email")} />
      </Field>
      <Field label="Phone" error={form.errors.phone} optional>
        <Input type="tel" maxLength={25} autoComplete="off" {...form.field("phone")} />
      </Field>
      <Field label="Interested in" error={form.errors.interest} optional>
        <Textarea rows={3} maxLength={1500} {...form.field("interest")} />
      </Field>
    </>
  );
}

function LeadSheet({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const { record: lead, error, reload, patch, save, addNote } = useRecord<Lead>("lead", id, onChanged);
  // A ref and not state: closing right after the last key must already see it.
  const dirty = useRef(false);
  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  const assignees = useAssigneeOptions(lead?.assignee ?? null);
  return (
    <RecordSheet
      noun="lead"
      title={lead?.name ?? ""}
      record={lead}
      error={error}
      isDirty={() => dirty.current}
      onRetry={reload}
      onDelete={() => api.delete(`/leads/${id}`)}
      onClose={(deleted) => {
        if (deleted) onChanged();
        onClose();
      }}
    >
      {lead && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status">
              <Select
                options={statusOptions("lead")}
                value={lead.status}
                disabled={save.pending}
                onChange={(event) => void save.run({ status: event.target.value })}
              />
            </Field>
            <Field label="Assigned to">
              <Select
                options={assignees}
                value={lead.assignee?.id ?? ""}
                disabled={save.pending}
                onChange={(event) => void save.run({ assignee_id: event.target.value || null })}
              />
            </Field>
          </div>
          <EditLead lead={lead} onSave={patch} onDirty={setDirty} />
          <Notes notes={lead.notes} onAdd={addNote} />
        </>
      )}
    </RecordSheet>
  );
}

function EditLead({ lead, onSave, onDirty }: { lead: Lead; onSave: (changes: Record<string, unknown>) => Promise<void>; onDirty: (dirty: boolean) => void }) {
  const toast = useToast();
  const saved = { name: lead.name, email: lead.email, phone: lead.phone ?? "", interest: lead.interest ?? "" };
  const form = useForm({
    initial: saved,
    validate: checkLead,
    onSubmit: async ({ name, email, phone, interest }) => {
      await onSave({ name: name.trim(), email: email.trim(), phone: phone.trim() || null, interest: interest.trim() || null });
      toast.success("Lead saved");
    },
  });
  const changed = (Object.keys(saved) as (keyof typeof saved)[]).some((name) => form.values[name].trim() !== saved[name].trim());
  useEffect(() => onDirty(changed), [changed, onDirty]);
  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-4">
      <h3 className="text-base font-semibold">Contact details</h3>
      {form.formError && <Notice tone="danger">{form.formError}</Notice>}
      <LeadFields form={form} />
      <Button type="submit" size="sm" loading={form.submitting} disabled={!changed} className="justify-self-start">
        Save details
      </Button>
    </form>
  );
}
