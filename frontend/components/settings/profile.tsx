"use client";

import { CheckCircle2 } from "lucide-react";
import { useSession } from "@/components/app/session";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, PasswordInput } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { useForm } from "@/hooks/use-form";
import { api } from "@/lib/api";
import { ROLES } from "@/lib/roles";
import { checkName, checkNewPassword, PASSWORD_MIN } from "@/lib/validate";

export function ProfileSettings() {
  return (
    <>
      <PageHeader title="Profile" description="Your own account." />
      <div className="grid gap-6">
        <About />
        <Password />
      </div>
    </>
  );
}

function About() {
  const { user, reload } = useSession();
  const toast = useToast();
  const resend = useAction(() => api.post("/auth/resend-verification"), { success: `We sent a new link to ${user.email}` });
  const form = useForm({
    initial: { name: user.name },
    validate: ({ name }) => ({ name: checkName(name) }),
    onSubmit: async ({ name }) => {
      await api.patch("/auth/me", { name: name.trim() });
      toast.success("Name saved");
      reload();
    },
  });
  return (
    <Panel title="About you">
      <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
        {form.formError && <Notice tone="danger">{form.formError}</Notice>}
        <Field label="Your name" hint="Visitors see it when you answer them yourself." error={form.errors.name} required>
          <Input autoComplete="name" maxLength={100} {...form.field("name")} />
        </Field>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="font-semibold">Email</dt>
            <dd className="mt-1 break-words">{user.email}</dd>
            <dd className="mt-1">
              {user.email_verified ? (
                <span className="inline-flex items-center gap-1.5 text-success">
                  <CheckCircle2 aria-hidden="true" className="size-4" /> Confirmed
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-muted">
                  Not confirmed yet
                  <Button size="sm" variant="secondary" loading={resend.pending} onClick={() => void resend.run()}>
                    Send the link again
                  </Button>
                </span>
              )}
            </dd>
          </div>
          {user.role && (
            <div>
              <dt className="font-semibold">Your role</dt>
              <dd className="mt-1">{ROLES[user.role].name}</dd>
              <dd className="text-muted">{ROLES[user.role].text}</dd>
            </div>
          )}
        </dl>
        <Button type="submit" loading={form.submitting} disabled={form.values.name.trim() === user.name} className="justify-self-start">
          Save name
        </Button>
      </form>
    </Panel>
  );
}

function Password() {
  const { user } = useSession();
  const toast = useToast();
  const form = useForm({
    initial: { current_password: "", new_password: "" },
    validate: ({ current_password, new_password }) => ({
      current_password: current_password ? undefined : "Enter your current password",
      new_password: checkNewPassword(new_password),
    }),
    onSubmit: async (values) => {
      await api.post("/auth/change-password", values);
      form.setValues({ current_password: "", new_password: "" });
      toast.success("Password changed. Other devices are logged out.");
    },
  });
  return (
    <Panel title="Password" description="Changing it logs you out on every other device.">
      <form onSubmit={form.handleSubmit} noValidate className="grid max-w-md gap-5">
        {form.formError && <Notice tone="danger">{form.formError}</Notice>}
        {/* Tells password managers which account this belongs to. */}
        <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
        <Field label="Current password" error={form.errors.current_password} required>
          <PasswordInput autoComplete="current-password" {...form.field("current_password")} />
        </Field>
        <Field label="New password" hint={`At least ${PASSWORD_MIN} characters.`} error={form.errors.new_password} required>
          <PasswordInput autoComplete="new-password" maxLength={128} {...form.field("new_password")} />
        </Field>
        <Button type="submit" loading={form.submitting} className="justify-self-start">
          Change password
        </Button>
      </form>
    </Panel>
  );
}
