"use client";

import { useMemo, useState } from "react";
import { useSession } from "@/components/app/session";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { timezoneOptions } from "@/lib/timezones";
import type { Workspace } from "@/types";

export function WorkspaceSettings() {
  const { can } = useSession();
  return (
    <>
      <PageHeader title="Workspace" description="Facts about your business." />
      <div className="grid gap-6">
        <Details />
        {can("delete_workspace") && <DeleteWorkspace />}
      </div>
    </>
  );
}

function Details() {
  const { workspace, reload } = useSession();
  const toast = useToast();
  const zones = useMemo(() => timezoneOptions(workspace.timezone), [workspace.timezone]);
  const form = useForm({
    initial: {
      name: workspace.name,
      website: workspace.website ?? "",
      industry: workspace.industry ?? "",
      timezone: workspace.timezone,
    },
    validate: ({ name }) => ({ name: name.trim() ? undefined : "Enter the name of your business" }),
    onSubmit: async ({ name, website, industry, timezone }) => {
      const { workspace: saved } = await api.patch<{ workspace: Workspace }>("/workspace", {
        name: name.trim(),
        website: website.trim() || null,
        industry: industry.trim() || null,
        timezone,
      });
      form.setValue("website", saved.website ?? "");
      toast.success("Workspace saved");
      reload();
    },
  });
  return (
    <Panel title="Your business">
      <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
        {form.formError && <Notice tone="danger">{form.formError}</Notice>}
        <Field label="Business name" hint="Your chatbot uses it when it talks about you." error={form.errors.name} required>
          <Input autoComplete="organization" maxLength={100} {...form.field("name")} />
        </Field>
        <Field
          label="Website"
          optional
          hint="For your records. To teach your chatbot a website, add it under Knowledge."
          error={form.errors.website}
        >
          <Input type="url" inputMode="url" placeholder="yourshop.com" {...form.field("website")} />
        </Field>
        <Field label="Industry" optional error={form.errors.industry}>
          <Input placeholder="Bicycle shop" maxLength={80} {...form.field("industry")} />
        </Field>
        <Field label="Time zone" hint="Used for opening hours and reports." error={form.errors.timezone}>
          <Select options={zones} {...form.field("timezone")} />
        </Field>
        <Button type="submit" loading={form.submitting} className="justify-self-start">
          Save changes
        </Button>
      </form>
    </Panel>
  );
}

function DeleteWorkspace() {
  const { workspace } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <Panel title="Delete this workspace">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-md text-sm text-muted">
          Removes the chatbot, its knowledge, every conversation, lead and ticket, and your team&apos;s access.
        </p>
        <Button variant="danger" onClick={() => setOpen(true)}>
          Delete workspace
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete this workspace?"
        confirmLabel="Delete everything"
        typeToConfirm={workspace.name.trim()}
        onConfirm={async () => {
          await api.delete("/workspace", { confirm_name: workspace.name });
          // A full page load, so nothing of the deleted workspace stays in memory.
          window.location.replace("/onboarding");
          await new Promise(() => undefined);
        }}
      >
        Everything in {workspace.name} is deleted for good, and the chat disappears from your website. This can&apos;t be undone. Export
        your leads and tickets first if you need them.
      </ConfirmDialog>
    </Panel>
  );
}
