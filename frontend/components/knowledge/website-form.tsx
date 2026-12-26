"use client";

import { Problem } from "@/components/app/problem";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { planIncludes } from "@/lib/plan-features";
import type { Resync, Source, Workspace } from "@/types";

export const RESYNC_OPTIONS: { value: Resync; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
];

const PAGE_CHOICES = [1, 5, 10, 20].map((count) => ({
  value: String(count),
  label: count === 1 ? "Only this page" : `Up to ${count} pages`,
}));

export function WebsiteForm({ workspace, onAdded }: { workspace: Workspace; onAdded: (source: Source) => void }) {
  const canRepeat = planIncludes(workspace, "resync");
  const form = useForm({
    initial: { url: "", max_pages: "20", resync: (canRepeat ? "weekly" : "off") as Resync },
    validate: ({ url }) => ({ url: url.trim() ? undefined : "Enter a web address like yourshop.com" }),
    onSubmit: async ({ url, max_pages, resync }) => {
      const { source } = await api.post<{ source: Source }>("/knowledge/websites", {
        url: url.trim(),
        max_pages: Number(max_pages),
        resync,
      });
      onAdded(source);
    },
  });

  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
      <Problem message={form.formError} limit={form.limitReached} />
      <Field label="Web address" hint="We read the public pages that this page links to." error={form.errors.url} required>
        <Input type="url" inputMode="url" autoComplete="url" placeholder="yourshop.com" maxLength={500} {...form.field("url")} />
      </Field>
      <Field label="How much to read">
        <Select options={PAGE_CHOICES} {...form.field("max_pages")} />
      </Field>
      <div>
        <SegmentedControl
          legend="Check for changes"
          hideLegend={false}
          options={RESYNC_OPTIONS}
          value={form.values.resync}
          onChange={(value) => form.setValue("resync", value)}
          disabled={!canRepeat}
        />
        <p className="mt-1.5 text-sm text-muted">
          {canRepeat
            ? "We read the website again, so answers follow your changes."
            : "Automatic checks are part of a paid plan. You can still refresh the website yourself."}
        </p>
      </div>
      <Button type="submit" loading={form.submitting} className="justify-self-start">
        Read this website
      </Button>
    </form>
  );
}
