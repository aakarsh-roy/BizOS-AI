"use client";

import { useState } from "react";
import { useSession } from "@/components/app/session";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Switch } from "@/components/ui/choice";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { TextList } from "@/components/ui/text-list";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { api, ApiError, errorMessage } from "@/lib/api";
import { checkEmail } from "@/lib/validate";
import type { Workspace } from "@/types";

type Notifications = Workspace["notifications"];
type Kind = "on_lead" | "on_ticket" | "on_handoff" | "weekly";

const KINDS: { key: Kind; label: string; hint: string }[] = [
  { key: "on_handoff", label: "A visitor wants a person", hint: "Sent at once, so you can answer while they are still there." },
  { key: "on_lead", label: "New lead", hint: "A visitor left contact details." },
  { key: "on_ticket", label: "New ticket", hint: "The chatbot or your team created a ticket." },
  { key: "weekly", label: "Your week", hint: "Every Monday morning: chats, leads and the questions your chatbot could not answer." },
];

export function NotificationSettings() {
  const { workspace, reload } = useSession();
  // The server replaces the whole object, so every save sends all of it.
  const [saved, setSaved] = useState<Notifications>(workspace.notifications);
  const store = async (next: Notifications) => {
    const { workspace: result } = await api.patch<{ workspace: Workspace }>("/workspace", { notifications: next });
    setSaved(result.notifications);
    reload();
    return result.notifications;
  };
  const [changing, setChanging] = useState<{ key: Kind; value: boolean } | null>(null);
  const toggle = useAction(store, { success: "Saved" });

  return (
    <>
      <PageHeader title="Notifications" description="Emails about things that need you, and your week in numbers." />
      <div className="grid gap-6">
        <Panel title="Send an email for">
          <div className="grid gap-5">
            {KINDS.map(({ key, label, hint }) => (
              <Switch
                key={key}
                label={label}
                hint={hint}
                checked={changing?.key === key ? changing.value : saved[key]}
                disabled={toggle.pending}
                onChange={(event) => {
                  const value = event.target.checked;
                  setChanging({ key, value });
                  void toggle.run({ ...saved, [key]: value }).finally(() => setChanging(null));
                }}
              />
            ))}
          </div>
        </Panel>
        <Recipients saved={saved} store={store} />
      </div>
    </>
  );
}

function Recipients({ saved, store }: { saved: Notifications; store: (next: Notifications) => Promise<Notifications> }) {
  const toast = useToast();
  const [emails, setEmails] = useState(saved.recipients);
  const [errors, setErrors] = useState<Record<number, string | undefined>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const cleaned = emails.map((email) => email.trim()).filter(Boolean);
  const dirty = cleaned.join("\n") !== saved.recipients.join("\n");

  const save = async () => {
    // Empty rows are dropped first, so positions match the ones in the server's answer.
    setEmails(cleaned);
    const found = Object.fromEntries(cleaned.map((email, index) => [index, checkEmail(email)]).filter(([, problem]) => problem));
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setPending(true);
    setFailure(null);
    try {
      setEmails((await store({ ...saved, recipients: cleaned })).recipients);
      toast.success("Recipients saved");
    } catch (error) {
      const fields = error instanceof ApiError ? Object.entries(error.fields) : [];
      const rows = fields.flatMap(([name, text]) => {
        const row = /^notifications\.recipients\.(\d+)$/.exec(name);
        return row ? [[Number(row[1]), text] as const] : [];
      });
      setErrors(Object.fromEntries(rows));
      if (rows.length === 0) setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  };

  return (
    <Panel title="Who gets them">
      <div className="grid gap-5">
        {failure && <Notice tone="danger">{failure}</Notice>}
        <TextList
          legend="Email addresses"
          hint={
            cleaned.length > 0
              ? "Only these addresses get the emails. Remove all of them to send to the owner and admins."
              : "Now the owner and all admins get them. Add addresses to send them somewhere else instead."
          }
          itemLabel="Email"
          addLabel="Add an address"
          max={10}
          values={emails}
          onChange={(next) => {
            setEmails(next);
            setErrors({});
          }}
          itemErrors={errors}
          inputProps={{ type: "email", placeholder: "name@yourshop.com" }}
        />
        <Button loading={pending} disabled={!dirty} onClick={() => void save()} className="justify-self-start">
          Save recipients
        </Button>
      </div>
    </Panel>
  );
}
