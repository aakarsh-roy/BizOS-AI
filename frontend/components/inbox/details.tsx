"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { StatusPill } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { useAssigneeOptions } from "@/hooks/use-team";
import { formatDateTime, plural } from "@/lib/format";
import { pageLabel } from "@/lib/inbox";
import type { ConversationDetail } from "@/types";

const LINK = "font-medium break-words text-primary-text underline underline-offset-2";

interface DetailsProps {
  detail: ConversationDetail;
  messageCount: number;
  assigning: boolean;
  onAssign: (id: string) => void;
}

/** Who the visitor is and what came out of the chat. */
export function Details({ detail, messageCount, assigning, onAssign }: DetailsProps) {
  const { conversation, tickets, leads } = detail;
  const { visitor, page_url: page } = conversation;
  const assignees = useAssigneeOptions(conversation.assignee);
  return (
    <div className="grid gap-6 text-sm">
      <dl className="grid gap-3.5">
        <Row label="Name">{visitor.name ?? <Unknown />}</Row>
        <Row label="Email">
          {visitor.email ? (
            <a href={`mailto:${visitor.email}`} className={LINK}>
              {visitor.email}
            </a>
          ) : (
            <Unknown />
          )}
        </Row>
        <Row label="Started on page">
          {page && /^https?:\/\//.test(page) ? (
            <a href={page} target="_blank" rel="noopener noreferrer" className={LINK}>
              {pageLabel(page)}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <Unknown />
          )}
        </Row>
        <Row label="First message">{formatDateTime(conversation.created_at)}</Row>
        <Row label="Length">{plural(messageCount, "message")}</Row>
      </dl>

      <Field label="Assigned to">
        <Select
          options={assignees}
          value={conversation.assignee?.id ?? ""}
          disabled={assigning}
          onChange={(event) => onAssign(event.target.value)}
        />
      </Field>

      <section>
        <h3 className="font-semibold">Tickets from this chat</h3>
        {tickets.length === 0 ? (
          <p className="mt-1 text-muted">None</p>
        ) : (
          <ul className="mt-2 grid gap-3">
            {tickets.map((ticket) => (
              <li key={ticket.id} className="grid justify-items-start gap-1.5">
                <Link href={`/tickets?id=${ticket.id}`} className={LINK}>
                  {ticket.reference}: {ticket.title}
                </Link>
                <StatusPill kind="ticket" status={ticket.status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="font-semibold">Leads from this chat</h3>
        {leads.length === 0 ? (
          <p className="mt-1 text-muted">None</p>
        ) : (
          <ul className="mt-2 grid gap-3">
            {leads.map((lead) => (
              <li key={lead.id} className="grid justify-items-start gap-1.5">
                <Link href={`/leads?id=${lead.id}`} className={LINK}>
                  {lead.name}
                </Link>
                <StatusPill kind="lead" status={lead.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Unknown() {
  return <span className="text-subtle">Not known</span>;
}
