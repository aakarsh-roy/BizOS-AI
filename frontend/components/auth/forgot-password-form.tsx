"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { checkEmail } from "@/lib/validate";
import { AuthHeading, TextLink } from "./auth-heading";

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm({
    initial: { email: "" },
    validate: ({ email }) => ({ email: checkEmail(email) }),
    onSubmit: async ({ email }) => {
      await api.post("/auth/forgot-password", { email: email.trim() });
      setSentTo(email.trim());
    },
  });

  if (sentTo) {
    return (
      <div role="status">
        <AuthHeading title="Check your email">
          <p>
            If <strong className="font-semibold text-ink">{sentTo}</strong> has an account, a link to choose a new
            password is on its way. It can take a few minutes, and it may land in spam.
          </p>
        </AuthHeading>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setSentTo(null)}>
            Use another email
          </Button>
        </div>
        <p className="mt-6 text-sm">
          <TextLink href="/login">Back to log in</TextLink>
        </p>
      </div>
    );
  }

  return (
    <>
      <AuthHeading title="Choose a new password">
        <p>Enter the email you log in with and we&apos;ll send you a link.</p>
      </AuthHeading>
      {form.formError && (
        <Notice tone="danger" className="mb-5">
          {form.formError}
        </Notice>
      )}
      <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
        <Field label="Email" error={form.errors.email} required>
          <Input type="email" autoComplete="username" inputMode="email" {...form.field("email")} />
        </Field>
        <Button type="submit" size="lg" loading={form.submitting}>
          Send the link
        </Button>
        <p className="text-sm">
          <TextLink href="/login">Back to log in</TextLink>
        </p>
      </form>
    </>
  );
}
