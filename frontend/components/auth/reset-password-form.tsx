"use client";

import { Button, ButtonLink } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { checkNewPassword, PASSWORD_MIN } from "@/lib/validate";
import { AuthHeading } from "./auth-heading";

export function ResetPasswordForm({ token }: { token: string }) {
  const form = useForm({
    initial: { password: "" },
    validate: ({ password }) => ({ password: checkNewPassword(password) }),
    onSubmit: async ({ password }) => {
      await api.post("/auth/reset-password", { token, password });
      window.location.replace("/login?reset=1");
      await new Promise(() => undefined);
    },
  });

  return (
    <>
      <AuthHeading title="Set your new password" />
      {form.formError && (
        <Notice
          tone="danger"
          className="mb-5"
          actions={
            <ButtonLink href="/forgot-password" size="sm" variant="secondary">
              Get a new link
            </ButtonLink>
          }
        >
          {form.formError}
        </Notice>
      )}
      <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
        <Field label="New password" hint={`At least ${PASSWORD_MIN} characters.`} error={form.errors.password} required>
          <PasswordInput autoComplete="new-password" {...form.field("password")} />
        </Field>
        <Button type="submit" size="lg" loading={form.submitting}>
          Save new password
        </Button>
      </form>
    </>
  );
}
