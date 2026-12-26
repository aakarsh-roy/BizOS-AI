"use client";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useForm } from "@/hooks/use-form";
import { formatDateTime, formatRelative } from "@/lib/format";
import type { Note } from "@/types";

/** Notes between colleagues. Visitors never see them. */
export function Notes({ notes, onAdd }: { notes: Note[]; onAdd: (text: string) => Promise<void> }) {
  const form = useForm({
    initial: { text: "" },
    validate: ({ text }) => ({ text: text.trim() ? undefined : "Write a note first" }),
    onSubmit: async ({ text }) => {
      await onAdd(text.trim());
      form.setValues({ text: "" });
    },
  });
  return (
    <section className="grid gap-4">
      <h3 className="text-base font-semibold">Notes</h3>
      {notes.length > 0 && (
        <ul className="grid gap-4">
          {notes.map((note) => (
            <li key={note.id} className="border-l-2 border-line-strong pl-3 text-sm">
              <p className="break-words whitespace-pre-wrap">{note.text}</p>
              <p className="mt-1 text-muted">
                {note.author},{" "}
                <time dateTime={note.created_at} title={formatDateTime(note.created_at)}>
                  {formatRelative(note.created_at)}
                </time>
              </p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={form.handleSubmit} noValidate className="grid justify-items-start gap-3">
        {form.formError && <Notice tone="danger">{form.formError}</Notice>}
        <Field label="Add a note" hint="Only your team can read it." error={form.errors.text} className="w-full">
          <Textarea rows={2} maxLength={2000} {...form.field("text")} />
        </Field>
        <Button type="submit" size="sm" variant="secondary" loading={form.submitting}>
          Add note
        </Button>
      </form>
    </section>
  );
}
