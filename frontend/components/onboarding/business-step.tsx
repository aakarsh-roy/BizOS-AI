"use client";

import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/choice";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useToast } from "@/components/ui/toast";
import { useForm } from "@/hooks/use-form";
import { api, errorMessage } from "@/lib/api";
import { normalizeUrl } from "@/lib/format";
import { planIncludes } from "@/lib/plan-features";
import type { Paginated, Source, Workspace } from "@/types";

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** Starts reading the website, unless this site was already added on an earlier visit. */
async function importWebsite(url: string, workspace: Workspace) {
  const { items } = await api.get<Paginated<Source>>("/knowledge/sources", { params: { type: "website", page_size: 100 } });
  if (items.some((source) => source.url && host(source.url) === host(url))) return;
  await api.post("/knowledge/websites", { url, max_pages: 20, resync: planIncludes(workspace, "resync") ? "weekly" : "off" });
}

export function BusinessStep({ workspace, onDone }: { workspace: Workspace | null; onDone: () => Promise<void> }) {
  const toast = useToast();
  const form = useForm({
    initial: { name: workspace?.name ?? "", website: workspace?.website ?? "", noWebsite: false },
    validate: ({ name, website, noWebsite }) => ({
      name: name.trim() ? undefined : "Enter the name of your business",
      website: noWebsite || normalizeUrl(website) ? undefined : "Enter a web address like yourshop.com",
    }),
    onSubmit: async ({ name, website, noWebsite }) => {
      const url = noWebsite ? null : normalizeUrl(website);
      const body = {
        name: name.trim(),
        website: url,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      const saved = await (workspace ? api.patch<{ workspace: Workspace }>("/workspace", body) : api.post<{ workspace: Workspace }>("/workspace", body));
      if (url) {
        // The workspace exists now. A failed import must not trap the owner on this step.
        await importWebsite(url, saved.workspace).catch((error: unknown) => toast.error(errorMessage(error)));
      }
      await onDone();
    },
  });

  return (
    <div className="max-w-lg">
      <h1 className="text-2xl font-semibold tracking-tight">Let&apos;s set up your chatbot</h1>
      <p className="mt-1.5 text-muted">
        It learns from your website, so it can answer in minutes. You can change everything later.
      </p>
      <form onSubmit={form.handleSubmit} noValidate className="mt-6 grid gap-5">
        {form.formError && <Notice tone="danger">{form.formError}</Notice>}
        <Field label="Business name" error={form.errors.name} required>
          <Input autoComplete="organization" {...form.field("name")} />
        </Field>
        <div className="grid gap-3">
          <Field
            label="Website"
            hint={form.values.noWebsite ? undefined : "We read up to 20 public pages."}
            error={form.values.noWebsite ? undefined : form.errors.website}
            required={!form.values.noWebsite}
          >
            <Input
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="yourshop.com"
              disabled={form.values.noWebsite}
              {...form.field("website")}
            />
          </Field>
          <Checkbox
            label="I don't have a website"
            hint="You can type answers or upload files instead."
            checked={form.values.noWebsite}
            onChange={(event) => form.setValue("noWebsite", event.target.checked)}
          />
        </div>
        <Button type="submit" size="lg" loading={form.submitting} className="justify-self-start max-sm:w-full">
          {form.values.noWebsite ? "Continue" : "Read my website"} <ArrowRight aria-hidden="true" />
        </Button>
      </form>
    </div>
  );
}
