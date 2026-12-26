"use client";

import { Button, ButtonLink } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, PasswordInput } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { checkName, checkNewPassword, PASSWORD_MIN } from "@/lib/validate";
import type { InviteInfo, Role } from "@/types";
import { AuthHeading } from "./auth-heading";

const ROLE_TEXT: Record<Role, string> = {
  owner: "You will be able to change everything.",
  admin: "You will be able to manage the chatbot, its knowledge and the team.",
  agent: "You will be able to answer visitors and follow up leads and tickets.",
};

export function InviteForm({ token }: { token: string }) {
  const { data, error, reload } = useApi<InviteInfo>(`/auth/invite/${encodeURIComponent(token)}`, {
    redirectToLogin: false,
    revalidateOnFocus: false,
  });
  const form = useForm({
    initial: { name: "", password: "" },
    validate: ({ name, password }) => ({ name: checkName(name), password: checkNewPassword(password) }),
    onSubmit: async ({ name, password }) => {
      await api.post("/auth/accept-invite", { token, name: name.trim(), password });
      window.location.replace("/overview");
      await new Promise(() => undefined);
    },
  });

  if (error && error.status >= 400 && error.status < 500) {
    return (
      <>
        <AuthHeading title="This invitation no longer works">
          <p>{error.message} Ask the person who invited you to send a new one.</p>
        </AuthHeading>
        <ButtonLink href="/login" variant="secondary">
          Log in instead
        </ButtonLink>
      </>
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} className="py-4" />;
  if (!data) {
    return (
      <div role="status" className="grid gap-4">
        <span className="sr-only">Loading your invitation</span>
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  return (
    <>
      <AuthHeading title={`Join ${data.workspace_name}`}>
        <p>
          {data.invited_by} invited you. {ROLE_TEXT[data.role]}
        </p>
      </AuthHeading>
      {form.formError && (
        <Notice tone="danger" className="mb-5">
          {form.formError}
        </Notice>
      )}
      <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
        <Field label="Email">
          <Input type="email" name="email" autoComplete="username" value={data.email} readOnly className="bg-sunken text-muted" />
        </Field>
        <Field label="Your name" error={form.errors.name} required>
          <Input autoComplete="name" {...form.field("name")} />
        </Field>
        <Field label="Password" hint={`At least ${PASSWORD_MIN} characters.`} error={form.errors.password} required>
          <PasswordInput autoComplete="new-password" {...form.field("password")} />
        </Field>
        <Button type="submit" size="lg" loading={form.submitting}>
          Join {data.workspace_name}
        </Button>
      </form>
    </>
  );
}
