"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, PasswordInput } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { checkEmail, checkName, checkNewPassword, PASSWORD_MIN } from "@/lib/validate";
import { AuthHeading, TextLink } from "./auth-heading";

export function RegisterForm() {
  const router = useRouter();
  const form = useForm({
    initial: { name: "", email: "", password: "" },
    validate: ({ name, email, password }) => ({
      name: checkName(name),
      email: checkEmail(email),
      password: checkNewPassword(password),
    }),
    onSubmit: async ({ name, email, password }) => {
      await api.post("/auth/register", { name: name.trim(), email: email.trim(), password });
      router.replace("/onboarding");
      await new Promise(() => undefined);
    },
  });

  return (
    <>
      <AuthHeading title="Create your account">
        <p>
          Already have one? <TextLink href="/login">Log in</TextLink>
        </p>
      </AuthHeading>
      {form.formError && (
        <Notice tone="danger" className="mb-5">
          {form.formError}
        </Notice>
      )}
      <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
        <Field label="Your name" error={form.errors.name} required>
          <Input autoComplete="name" {...form.field("name")} />
        </Field>
        <Field label="Email" error={form.errors.email} required>
          <Input type="email" autoComplete="username" inputMode="email" {...form.field("email")} />
        </Field>
        <Field label="Password" hint={`At least ${PASSWORD_MIN} characters.`} error={form.errors.password} required>
          <PasswordInput autoComplete="new-password" {...form.field("password")} />
        </Field>
        <Button type="submit" size="lg" loading={form.submitting}>
          Create account
        </Button>
        <p className="text-sm text-muted">
          By creating an account you agree to the{" "}
          <TextLink href="/terms" className="font-medium">
            terms
          </TextLink>{" "}
          and{" "}
          <TextLink href="/privacy" className="font-medium">
            privacy policy
          </TextLink>
          .
        </p>
      </form>
    </>
  );
}
