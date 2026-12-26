"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, PasswordInput } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { signedIn } from "@/lib/signed-in";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { safeNext } from "@/lib/navigation";
import { checkEmail } from "@/lib/validate";
import type { Session, User } from "@/types";
import { AuthHeading, TextLink } from "./auth-heading";

interface LoginFormProps {
  next?: string;
  notice?: "expired" | "reset";
  signupEnabled: boolean;
}

export function LoginForm({ next, notice, signupEnabled }: LoginFormProps) {
  const router = useRouter();

  // Someone who is still logged in goes straight to their workspace.
  useEffect(() => {
    if (notice || !signedIn.get()) return;
    api
      .get<Session>("/auth/me", { redirectToLogin: false })
      .then(({ workspace }) => router.replace(workspace ? safeNext(next) : "/onboarding"))
      .catch(() => signedIn.set(false));
  }, [next, notice, router]);

  const form = useForm({
    initial: { email: "", password: "" },
    validate: ({ email, password }) => ({
      email: checkEmail(email),
      password: password ? undefined : "Enter your password",
    }),
    onSubmit: async ({ email, password }) => {
      const { user } = await api.post<{ user: User }>("/auth/login", { email: email.trim(), password });
      // A full load, so nothing cached for a previous person is reused.
      window.location.replace(user.role ? safeNext(next) : "/onboarding");
      await new Promise(() => undefined);
    },
  });

  return (
    <>
      <AuthHeading title="Log in">
        {signupEnabled && (
          <p>
            New here? <TextLink href="/register">Create an account</TextLink>
          </p>
        )}
      </AuthHeading>
      {notice === "expired" && !form.formError && (
        <Notice className="mb-5">You were logged out because you were away for a while. Log in to continue.</Notice>
      )}
      {notice === "reset" && !form.formError && (
        <Notice tone="success" className="mb-5">
          Your new password is saved. Log in with it now.
        </Notice>
      )}
      {form.formError && (
        <Notice tone="danger" className="mb-5">
          {form.formError}
        </Notice>
      )}
      <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
        <Field label="Email" error={form.errors.email} required>
          <Input type="email" autoComplete="username" inputMode="email" {...form.field("email")} />
        </Field>
        <Field
          label="Password"
          error={form.errors.password}
          required
          aside={
            <TextLink href="/forgot-password" className="font-medium">
              Forgot password?
            </TextLink>
          }
        >
          <PasswordInput autoComplete="current-password" {...form.field("password")} />
        </Field>
        <Button type="submit" size="lg" loading={form.submitting}>
          Log in
        </Button>
      </form>
    </>
  );
}
