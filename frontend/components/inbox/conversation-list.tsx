"use client";

import { Inbox as InboxIcon, SearchX, SlidersHorizontal } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { useSession } from "@/components/app/session";
import { statusOptions } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, SearchInput, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import type { useApi } from "@/hooks/use-api";
import { useNow } from "@/hooks/use-now";
import { useAssigneeFilter } from "@/hooks/use-team";
import { formatAge, formatDateTime, formatNumber } from "@/lib/format";
import { previewText } from "@/lib/inbox";
import { cn } from "@/lib/utils";
import type { Conversation, ConversationList as ListData, ConversationStatus } from "@/types";

export interface InboxFilters {
  status: string;
  q: string;
  assignee: string;
  channel: string;
  from: string;
  to: string;
}

/** The kind of chat. Test chats only appear when someone asks for them. */
const CHANNELS = [
  { value: "", label: "Visitors" },
  { value: "test", label: "Test chats by your team" },
];

const ORDER: ConversationStatus[] = ["waiting", "human", "bot", "closed"];
const STATUSES = statusOptions("conversation").toSorted((a, b) => ORDER.indexOf(a.value) - ORDER.indexOf(b.value));

interface ConversationListProps {
  list: Pick<ReturnType<typeof useApi<ListData>>, "data" | "error" | "isLoading" | "reload">;
  filters: InboxFilters;
  onFilter: (patch: Partial<InboxFilters>) => void;
  onPage: (page: number) => void;
  openId: string;
  hrefFor: (id: string) => string;
  onOpen: (id: string) => void;
  className?: string;
}

export function ConversationList({ list, filters, onFilter, onPage, openId, hrefFor, onOpen, className }: ConversationListProps) {
  const { data, error, isLoading, reload } = list;
  const { can } = useSession();
  const now = useNow();
  const assignees = useAssigneeFilter();
  const more = [filters.assignee, filters.channel, filters.from, filters.to].filter(Boolean).length;
  const [showMore, setShowMore] = useState(more > 0);
  const filtered = more > 0 || Boolean(filters.q || filters.status);
  const counts = data?.counts;
  const all = counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : undefined;
  const clear = () => onFilter({ status: "", q: "", assignee: "", channel: "", from: "", to: "" });

  return (
    <section aria-label="Conversations" className={cn("flex min-h-0 flex-col bg-surface", className)}>
      <div className="grid shrink-0 gap-3 border-b border-line px-4 pt-4 pb-3">
        <h1 className="text-xl font-semibold tracking-tight">Inbox</h1>
        <div className="flex gap-2">
          <SearchInput
            label="Search all messages"
            value={filters.q}
            onChange={(q) => onFilter({ q })}
            className="flex-1"
          />
          <Button variant="secondary" aria-expanded={showMore} aria-controls="inbox-filters" onClick={() => setShowMore(!showMore)} className="px-3">
            <SlidersHorizontal aria-hidden="true" />
            <span className="sr-only">Filters</span>
            {more > 0 && (
              <span className="tnum">
                {more}
                <span className="sr-only"> in use</span>
              </span>
            )}
          </Button>
        </div>
        <div id="inbox-filters" hidden={!showMore}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Assigned to">
              <Select options={assignees} value={filters.assignee} onChange={(event) => onFilter({ assignee: event.target.value })} />
            </Field>
            <Field label="Show">
              <Select options={CHANNELS} value={filters.channel} onChange={(event) => onFilter({ channel: event.target.value })} />
            </Field>
            <Field label="Started from" className="grid-cols-[minmax(0,1fr)]">
              <Input type="date" className="px-2" max={filters.to || undefined} value={filters.from} onChange={(event) => onFilter({ from: event.target.value })} />
            </Field>
            <Field label="Started until" className="grid-cols-[minmax(0,1fr)]">
              <Input type="date" className="px-2" min={filters.from || undefined} value={filters.to} onChange={(event) => onFilter({ to: event.target.value })} />
            </Field>
          </div>
        </div>
        <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
          <StatusFilter label="All" count={all} active={!filters.status} onClick={() => onFilter({ status: "" })} />
          {STATUSES.map(({ value, label }) => (
            <StatusFilter
              key={value}
              label={label}
              count={counts?.[value]}
              active={filters.status === value}
              attention={value === "waiting" && (counts?.waiting ?? 0) > 0}
              onClick={() => onFilter({ status: value })}
            />
          ))}
        </div>
      </div>

      {error && data && (
        <p role="status" className="border-b border-line bg-sunken px-4 py-2 text-sm text-muted">
          The list is not up to date. Trying again.
        </p>
      )}
      <div className={cn("min-h-0 flex-1 overflow-y-auto", isLoading && data && "opacity-60")}>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <ListSkeleton />
        ) : data.items.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={<SearchX />}
              title="No conversations match"
              action={
                <Button variant="secondary" onClick={clear}>
                  Clear all filters
                </Button>
              }
            >
              Try other words or another status.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<InboxIcon />}
              title="No conversations yet"
              action={can("install") && <ButtonLink href="/install">Add the chat to your website</ButtonLink>}
            >
              When a visitor writes to your chatbot, the chat appears here.
            </EmptyState>
          )
        ) : (
          <ul>
            {data.items.map((conversation) => (
              <Row
                key={conversation.id}
                conversation={conversation}
                now={now}
                open={conversation.id === openId}
                href={hrefFor(conversation.id)}
                onOpen={() => onOpen(conversation.id)}
              />
            ))}
          </ul>
        )}
      </div>
      {data && (
        <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={onPage} className="shrink-0 border-t border-line py-2" />
      )}
    </section>
  );
}

interface StatusFilterProps {
  label: string;
  count: number | undefined;
  active: boolean;
  attention?: boolean;
  onClick: () => void;
}

function StatusFilter({ label, count, active, attention, onClick }: StatusFilterProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-xs font-medium whitespace-nowrap",
        active ? "border-primary-text bg-primary-soft text-primary-text" : "border-line text-muted hover:bg-hover hover:text-ink",
      )}
    >
      {label}
      {count !== undefined && (
        <span className={cn("tnum font-semibold", attention && "rounded-xs bg-attention px-1 text-attention-ink")}>{formatNumber(count)}</span>
      )}
    </button>
  );
}

interface RowProps {
  conversation: Conversation;
  now: Date;
  open: boolean;
  href: string;
  onOpen: () => void;
}

function Row({ conversation, now, open, href, onOpen }: RowProps) {
  const { status, assignee, title, updated_at: updated } = conversation;
  // Opening a chat marks it as read. The list hears about it a moment later.
  const unread = conversation.unread && !open;
  const { name, email } = conversation.visitor;
  // Most visitors never give a name. Their question then tells the chats apart.
  const headline = name || email || title;
  const preview = previewText(conversation.last_message);
  const follow = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <li className="border-b border-line">
      <a
        id={`chat-${conversation.id}`}
        href={href}
        onClick={follow}
        aria-current={open ? "true" : undefined}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-0.5 border-l-3 border-transparent py-3 pr-4 pl-3.25 text-sm focus-visible:-outline-offset-2",
          open ? "bg-primary-soft" : "hover:bg-hover",
          status === "waiting" && "border-attention",
        )}
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            {unread && (
              <span className="size-2 shrink-0 rounded-full bg-attention">
                <span className="sr-only">Unread</span>
              </span>
            )}
            <span className={cn("truncate", unread ? "font-bold" : "font-semibold")}>{headline}</span>
          </span>
          <time dateTime={updated} title={formatDateTime(updated)} className="shrink-0 text-xs text-subtle">
            {formatAge(updated, now)}
          </time>
        </span>
        {headline !== title && <span className="truncate text-ink">{title}</span>}
        {preview && preview !== title && <span className="truncate text-muted">{preview}</span>}
        {status === "waiting" ? (
          <span className="text-xs font-semibold text-attention-text">Needs a person</span>
        ) : status === "human" ? (
          <span className="text-xs font-medium text-info">{assignee ? `With ${assignee.name}` : "With your team"}</span>
        ) : status === "closed" ? (
          <span className="text-xs text-subtle">Closed</span>
        ) : null}
      </a>
    </li>
  );
}

function ListSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading</span>
      {Array.from({ length: 7 }, (_, index) => (
        <div key={index} className="grid gap-2 border-b border-line px-4 py-3.5">
          <Skeleton className="w-1/3" />
          <Skeleton className="w-4/5" />
        </div>
      ))}
    </div>
  );
}
