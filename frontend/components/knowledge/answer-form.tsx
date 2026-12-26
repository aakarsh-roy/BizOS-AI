"use client";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import type { Source } from "@/types";

/** One question with the answer the owner wants visitors to get. */
export function AnswerForm({ onAdded }: { onAdded: (source: Source) => void }) {
  const form = useForm({
    initial: { question: "", answer: "" },
    validate: ({ question, answer }) => ({
      question: question.trim() ? undefined : "Enter a question",
      answer: answer.trim() ? undefined : "Enter the answer",
    }),
    onSubmit: async ({ question, answer }) => {
      const { source } = await api.post<{ source: Source }>("/knowledge/answers", {
        question: question.trim(),
        answer: answer.trim(),
      });
      form.setValues({ question: "", answer: "" });
      onAdded(source);
    },
  });

  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-4">
      {form.formError && <Notice tone="danger">{form.formError}</Notice>}
      <Field label="A question customers ask" error={form.errors.question} required>
        <Input placeholder="Are you open on Sundays?" {...form.field("question")} />
      </Field>
      <Field label="Your answer" error={form.errors.answer} required>
        <Textarea rows={3} placeholder="Yes, from 11 am to 6 pm." {...form.field("answer")} />
      </Field>
      <Button type="submit" variant="secondary" loading={form.submitting} className="justify-self-start">
        Add this answer
      </Button>
    </form>
  );
}
