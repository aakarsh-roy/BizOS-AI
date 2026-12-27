"use client";

import { useEffect } from "react";
import { Problem } from "@/components/app/problem";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import type { Source } from "@/types";

type AnswerValues = { question: string; answer: string };

interface AnswerFormProps {
  onAdded: (source: Source) => void;
  /** Fills the form, to edit an answer or to answer a visitor's question. */
  initial?: AnswerValues;
  /** Where the answer goes. Without it, a new answer is added. */
  save?: (values: AnswerValues) => Promise<{ source: Source }>;
  submitLabel?: string;
  /** Tells the page around it whether there is text that was not added yet. */
  onTyped?: (typed: boolean) => void;
}

/** One question with the answer the owner wants visitors to get. */
export function AnswerForm({ onAdded, initial, save, submitLabel = "Add this answer", onTyped }: AnswerFormProps) {
  const form = useForm({
    initial: initial ?? { question: "", answer: "" },
    validate: ({ question, answer }) => ({
      question: !question.trim() ? "Enter a question" : question.trim().length < 3 ? "Write the whole question" : undefined,
      answer: answer.trim() ? undefined : "Enter the answer",
    }),
    onSubmit: async ({ question, answer }) => {
      const values = { question: question.trim(), answer: answer.trim() };
      const { source } = await (save ? save(values) : api.post<{ source: Source }>("/knowledge/answers", values));
      if (!initial) form.setValues({ question: "", answer: "" });
      onAdded(source);
    },
  });

  const typed =
    form.values.question.trim() !== (initial?.question ?? "").trim() || form.values.answer.trim() !== (initial?.answer ?? "").trim();
  useEffect(() => {
    onTyped?.(typed);
    return () => onTyped?.(false);
  }, [onTyped, typed]);

  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-4">
      <Problem message={form.formError} limit={form.limitReached} />
      <Field label="A question customers ask" error={form.errors.question} required>
        <Input placeholder="Are you open on Sundays?" maxLength={300} {...form.field("question")} />
      </Field>
      <Field label="Your answer" error={form.errors.answer} required>
        <Textarea rows={initial ? 5 : 3} maxLength={4000} placeholder="Yes, from 11 am to 6 pm." {...form.field("answer")} />
      </Field>
      <Button type="submit" variant={initial || save ? "primary" : "secondary"} loading={form.submitting} className="justify-self-start">
        {submitLabel}
      </Button>
    </form>
  );
}
