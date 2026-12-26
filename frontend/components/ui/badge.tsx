import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ConversationStatus, LeadStatus, SourceStatus, TicketPriority, TicketStatus } from "@/types";

export type Tone = "neutral" | "primary" | "success" | "info" | "danger" | "attention";

const TONES: Record<Tone, string> = {
  neutral: "border-line bg-sunken text-muted",
  primary: "border-primary-line bg-primary-soft text-primary-text",
  success: "border-success-line bg-success-soft text-success",
  info: "border-info-line bg-info-soft text-info",
  danger: "border-danger-line bg-danger-soft text-danger",
  attention: "border-attention-line bg-attention-soft text-attention-text",
};

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-sm border px-1.5 text-xs font-semibold whitespace-nowrap [&_svg]:size-3.5",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A number that needs attention. Only for waiting conversations and unread messages. */
export function CountBadge({ count, label }: { count: number; label: string }) {
  if (count <= 0) return null;
  return (
    <span className="tnum inline-grid h-5 min-w-5 place-items-center rounded-sm bg-attention px-1 text-xs font-bold text-attention-ink">
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="sr-only">{`${count} ${label}`}</span>
    </span>
  );
}

const STATUS = {
  conversation: {
    bot: { label: "Chatbot", tone: "neutral" },
    waiting: { label: "Needs a person", tone: "attention" },
    human: { label: "With your team", tone: "primary" },
    closed: { label: "Closed", tone: "neutral" },
  } satisfies Record<ConversationStatus, { label: string; tone: Tone }>,
  source: {
    queued: { label: "Waiting to start", tone: "neutral" },
    processing: { label: "Reading", tone: "info" },
    ready: { label: "Ready", tone: "success" },
    failed: { label: "Failed", tone: "danger" },
  } satisfies Record<SourceStatus, { label: string; tone: Tone }>,
  ticket: {
    open: { label: "Open", tone: "primary" },
    in_progress: { label: "In progress", tone: "info" },
    resolved: { label: "Resolved", tone: "success" },
    closed: { label: "Closed", tone: "neutral" },
  } satisfies Record<TicketStatus, { label: string; tone: Tone }>,
  priority: {
    urgent: { label: "Urgent", tone: "danger" },
    high: { label: "High", tone: "info" },
    medium: { label: "Medium", tone: "neutral" },
    low: { label: "Low", tone: "neutral" },
  } satisfies Record<TicketPriority, { label: string; tone: Tone }>,
  lead: {
    new: { label: "New", tone: "primary" },
    contacted: { label: "Contacted", tone: "info" },
    qualified: { label: "Qualified", tone: "info" },
    won: { label: "Won", tone: "success" },
    lost: { label: "Lost", tone: "neutral" },
  } satisfies Record<LeadStatus, { label: string; tone: Tone }>,
};

type StatusKind = keyof typeof STATUS;

/** The one place that names and colours a status, so every screen agrees. */
export function StatusPill<K extends StatusKind>({ kind, status }: { kind: K; status: keyof (typeof STATUS)[K] & string }) {
  const { label, tone } = (STATUS[kind] as Record<string, { label: string; tone: Tone }>)[status];
  return (
    <Badge tone={tone}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </Badge>
  );
}

/** Options for a filter or a select, in the same words as StatusPill. */
export function statusOptions<K extends StatusKind>(kind: K): { value: keyof (typeof STATUS)[K] & string; label: string }[] {
  return Object.entries(STATUS[kind]).map(([value, { label }]) => ({
    value: value as keyof (typeof STATUS)[K] & string,
    label,
  }));
}
