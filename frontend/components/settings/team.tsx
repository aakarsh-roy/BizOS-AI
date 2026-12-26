"use client";

import { Link2, MoreHorizontal, UserCog, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { Problem } from "@/components/app/problem";
import { useSession } from "@/components/app/session";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { RadioCards } from "@/components/ui/choice";
import { CopyButton } from "@/components/ui/copy-button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Menu, MenuItem } from "@/components/ui/menu";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { useForm } from "@/hooks/use-form";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatRelative } from "@/lib/format";
import { ROLES } from "@/lib/roles";
import { checkEmail } from "@/lib/validate";
import type { Team, TeamInvite, TeamMember } from "@/types";

type InviteRole = "admin" | "agent";
const ROLE_CHOICES = (["agent", "admin"] as const).map((role) => ({
  value: role as InviteRole,
  label: ROLES[role].name,
  hint: ROLES[role].text,
}));

export function TeamSettings() {
  const { user } = useSession();
  const toast = useToast();
  const { data, error, reload } = useApi<Team>("/team");
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const [selected, setSelected] = useState<TeamMember | null>(null);
  const [dialog, setDialog] = useState<"role" | "remove" | null>(null);

  const act = (member: TeamMember, next: "role" | "remove") => {
    setSelected(member);
    setDialog(next);
  };

  return (
    <>
      <PageHeader
        title="Team"
        description="People who can log in to this workspace."
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlus aria-hidden="true" /> Invite someone
          </Button>
        }
      />
      <div className="grid gap-6">
        <Panel title="Members" flush>
          {error && !data ? (
            <ErrorState error={error} onRetry={reload} />
          ) : !data ? (
            <SkeletonRows rows={3} />
          ) : (
            <DataTable
              caption="Team members"
              rows={data.members}
              rowKey={(member) => member.id}
              columns={[
                {
                  key: "name",
                  header: "Name",
                  cell: (member) => (
                    <span className="flex items-center gap-3">
                      <Avatar name={member.name} />
                      <span className="min-w-0">
                        <span className="block">
                          {member.name}
                          {member.id === user.id && <span className="font-normal text-muted"> (you)</span>}
                        </span>
                        <span className="block font-normal break-all text-muted">{member.email}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  key: "role",
                  header: "Role",
                  width: "7rem",
                  cell: (member) => <Badge tone={member.role === "owner" ? "primary" : "neutral"}>{ROLES[member.role].name}</Badge>,
                },
                { key: "joined", header: "Joined", width: "8rem", cell: (member) => formatDate(member.joined_at) },
                {
                  key: "menu",
                  header: "Actions",
                  width: "4rem",
                  align: "right",
                  corner: true,
                  cell: (member) =>
                    member.role !== "owner" &&
                    member.id !== user.id && (
                      <Menu
                        trigger={
                          <IconButton size="sm" label={`Actions for ${member.name}`}>
                            <MoreHorizontal />
                          </IconButton>
                        }
                      >
                        <MenuItem icon={<UserCog />} onSelect={() => act(member, "role")}>
                          Change role
                        </MenuItem>
                        <MenuItem icon={<X />} tone="danger" onSelect={() => act(member, "remove")}>
                          Remove from team
                        </MenuItem>
                      </Menu>
                    ),
                },
              ]}
            />
          )}
        </Panel>

        {data && data.invites.length > 0 && <Invites invites={data.invites} onChanged={reload} onLink={setLink} />}

        <Panel title="What each role can do">
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            {Object.values(ROLES).map((role) => (
              <div key={role.name}>
                <dt className="font-semibold">{role.name}</dt>
                <dd className="mt-0.5 text-muted">{role.text}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>

      <Dialog open={inviting} onOpenChange={setInviting} title="Invite someone" description="They choose their own password with the link you send.">
        <InviteForm
          onInvited={(next) => {
            reload();
            setInviting(false);
            setLink(next);
          }}
        />
      </Dialog>
      <Dialog
        open={link !== null}
        onOpenChange={() => setLink(null)}
        title="Invitation ready"
        footer={
          <Button variant="secondary" onClick={() => setLink(null)}>
            Done
          </Button>
        }
      >
        {link && (
          <div className="grid gap-4">
            <p className="text-sm text-muted">
              Send this link to <span className="font-semibold break-all text-ink">{link.email}</span>, for example on WhatsApp. If
              email is set up for this installation, they also get it that way. The link works for 7 days and is shown only now.
            </p>
            <Field label="Invitation link">
              <Input readOnly value={link.url} onFocus={(event) => event.target.select()} className="font-mono" />
            </Field>
            <CopyButton text={link.url} label="Copy link" variant="primary" className="justify-self-start" />
          </div>
        )}
      </Dialog>

      <Dialog open={dialog === "role"} onOpenChange={() => setDialog(null)} title={`Change the role of ${selected?.name ?? ""}`}>
        {selected && (
          <RoleForm
            member={selected}
            onSaved={() => {
              setDialog(null);
              reload();
            }}
          />
        )}
      </Dialog>
      <ConfirmDialog
        open={dialog === "remove"}
        onOpenChange={() => setDialog(null)}
        title={`Remove ${selected?.name ?? ""}?`}
        confirmLabel="Remove from team"
        onConfirm={async () => {
          await api.delete(`/team/members/${selected?.id}`);
          toast.success(`${selected?.name} was removed`);
          reload();
        }}
      >
        They are logged out at once and lose access. Their conversations, leads and tickets stay and become unassigned.
      </ConfirmDialog>
    </>
  );
}

function InviteForm({ onInvited }: { onInvited: (link: { email: string; url: string }) => void }) {
  const form = useForm({
    initial: { email: "", role: "agent" as InviteRole },
    validate: ({ email }) => ({ email: checkEmail(email) }),
    onSubmit: async ({ email, role }) => {
      const { invite, invite_url } = await api.post<{ invite: TeamInvite; invite_url: string }>("/team/invites", {
        email: email.trim(),
        role,
      });
      onInvited({ email: invite.email, url: invite_url });
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
      <Problem message={form.formError} limit={form.limitReached} />
      <Field label="Email" error={form.errors.email} required>
        <Input type="email" autoComplete="off" {...form.field("email")} />
      </Field>
      <RadioCards
        legend="Role"
        options={ROLE_CHOICES}
        value={form.values.role}
        onChange={(role) => form.setValue("role", role)}
        className="sm:grid-cols-2"
      />
      <Button type="submit" loading={form.submitting} className="justify-self-start">
        Create invitation
      </Button>
    </form>
  );
}

function RoleForm({ member, onSaved }: { member: TeamMember; onSaved: () => void }) {
  const toast = useToast();
  const [role, setRole] = useState<InviteRole>(member.role === "admin" ? "admin" : "agent");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setPending(true);
    setError(null);
    try {
      await api.patch(`/team/members/${member.id}`, { role });
      toast.success(`${member.name} is now ${role === "admin" ? "an admin" : "an agent"}`);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
      setPending(false);
    }
  };
  return (
    <div className="grid gap-5">
      <Problem message={error} />
      <RadioCards legend="Role" options={ROLE_CHOICES} value={role} onChange={setRole} className="sm:grid-cols-2" />
      <Button loading={pending} disabled={role === member.role} onClick={() => void save()} className="justify-self-start">
        Save role
      </Button>
    </div>
  );
}

interface InvitesProps {
  invites: TeamInvite[];
  onChanged: () => void;
  onLink: (link: { email: string; url: string }) => void;
}

function Invites({ invites, onChanged, onLink }: InvitesProps) {
  const cancel = useAction((id: string) => api.delete(`/team/invites/${id}`), { success: "Invitation cancelled", onSuccess: onChanged });
  // The link itself is not stored, so inviting the same address again makes a new one.
  const renew = useAction(
    (invite: TeamInvite) =>
      api.post<{ invite: TeamInvite; invite_url: string }>("/team/invites", { email: invite.email, role: invite.role }),
    {
      onSuccess: ({ invite, invite_url }) => {
        onChanged();
        onLink({ email: invite.email, url: invite_url });
      },
    },
  );
  const pending = cancel.pending || renew.pending;
  return (
    <Panel title="Waiting for an answer" description="Invitations that were not accepted yet." flush>
      <ul>
        {invites.map((invite) => (
          <li
            key={invite.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line px-4 py-3.5 last:border-0 sm:px-5"
          >
            <div className="min-w-0 text-sm">
              <p className="font-semibold break-all">{invite.email}</p>
              <p className="text-muted">
                {ROLES[invite.role].name}, link works until {formatDate(invite.expires_at)} (sent {formatRelative(invite.created_at)})
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => void renew.run(invite)}>
                <Link2 aria-hidden="true" /> New link
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                aria-label={`Cancel the invitation for ${invite.email}`}
                onClick={() => void cancel.run(invite.id)}
              >
                Cancel
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
