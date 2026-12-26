"use client";

import { Check, Circle, Hand, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useSession } from "@/components/app/session";
import { StatusPill } from "@/components/ui/badge";
import { ButtonLink, IconButton } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Stat, StatGroup } from "@/components/ui/stat";
import { ErrorState, Skeleton, SkeletonRows } from "@/components/ui/states";
import { UsageMeter } from "@/components/analytics/usage-meter";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { useNow } from "@/hooks/use-now";
import { api, type ApiError } from "@/lib/api";
import { previousRate, relativeChange } from "@/lib/analytics";
import { addDays, todayIn } from "@/lib/days";
import { formatDateTime, formatNumber, formatPercent, formatRelative, plural } from "@/lib/format";
import { visitorName } from "@/lib/inbox";
import { cn } from "@/lib/utils";
import type { Analytics, ChatbotResponse, ConversationList, KnowledgeGap, Lead, Paginated, Setup, Ticket } from "@/types";

const LINK = "font-semibold text-primary-text underline underline-offset-2";

export function Overview() {
  const { user } = useSession();
  const { data: bot } = useApi<ChatbotResponse>("/chatbot");
  return (
    <>
      <PageHeader title={`Hello, ${user.name.split(" ")[0]}`} description="What your chatbot did and what needs you." />
      <div className="grid gap-6">
        {bot?.engine.mode === "basic" && (
          <Notice title="Your chatbot gives basic answers for now">
            It finds the matching passage in your knowledge and shows it, but does not write its own replies yet. That changes when the
            person who installed this app connects an AI key.
          </Notice>
        )}
        <Waiting />
        <SetupChecklist />
        <Week />
        <div className="grid gap-6 lg:grid-cols-2">
          <LatestLeads />
          <LatestTickets />
        </div>
        <Gaps />
      </div>
    </>
  );
}

/** Someone is waiting right now, so this comes before everything else. */
function Waiting() {
  const now = useNow();
  const { data, error, reload } = useApi<ConversationList>("/conversations", {
    params: { status: "waiting", page_size: 5 },
    refreshInterval: 10_000,
  });
  if (error && !data) return <Notice tone="danger" title="We couldn't check who is waiting" actions={<Retry onClick={reload} />} />;
  if (!data) return <Skeleton className="h-14 w-full rounded-lg" />;
  if (data.total === 0) {
    return (
      <p className="flex items-center gap-2.5 rounded-lg border border-line bg-surface px-4 py-3.5 text-sm text-muted sm:px-5">
        <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
        Nobody is waiting for a person.
      </p>
    );
  }
  return (
    <section className="overflow-hidden rounded-lg border border-attention-line bg-attention-soft">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <h2 className="flex items-center gap-2.5 text-base font-semibold">
          <Hand aria-hidden="true" className="size-5 shrink-0 text-attention-text" />
          {data.total === 1 ? "1 person is waiting for you" : `${data.total} people are waiting for you`}
        </h2>
        <ButtonLink href="/inbox?status=waiting" variant="attention" size="sm">
          Open inbox
        </ButtonLink>
      </header>
      <ul className="border-t border-attention-line bg-surface">
        {data.items.map((conversation) => (
          <Item
            key={conversation.id}
            href={`/inbox?id=${conversation.id}`}
            title={conversation.visitor.name || conversation.visitor.email ? visitorName(conversation) : conversation.title}
            detail={conversation.visitor.name || conversation.visitor.email ? conversation.title : null}
            iso={conversation.updated_at}
            now={now}
          />
        ))}
      </ul>
    </section>
  );
}

function SetupChecklist() {
  const { can } = useSession();
  const { data, mutate } = useApi<{ setup: Setup }>("/workspace/setup");
  const dismiss = useAction(() => api.post("/workspace/setup/dismiss"), {
    onSuccess: () => void mutate((current) => current && { setup: { ...current.setup, dismissed: true } }, { revalidate: false }),
  });
  const setup = data?.setup;
  // Agents cannot do any of these steps.
  if (!setup || setup.dismissed || !can("edit_chatbot")) return null;
  const steps = [
    { done: setup.knowledge_ready, title: "Add your knowledge", text: "Your website, files or your own answers.", href: "/knowledge", action: "Add knowledge" },
    { done: setup.customized, title: "Make the chatbot yours", text: "Its name, colours and welcome message.", href: "/chatbot", action: "Open chatbot" },
    { done: setup.tested, title: "Ask it a question", text: "See what your visitors will see.", href: "/onboarding?step=test", action: "Try it" },
    { done: setup.installed, title: "Put it on your website", text: "One line of code, with instructions.", href: "/install", action: "Install" },
  ];
  const left = steps.filter((step) => !step.done);
  if (left.length === 0) return null;
  return (
    <Panel
      title="Finish setting up"
      description={`${steps.length - left.length} of ${steps.length} steps done`}
      flush
      actions={
        <IconButton size="sm" label="Hide this list" disabled={dismiss.pending} onClick={() => void dismiss.run()}>
          <X />
        </IconButton>
      }
    >
      <ol>
        {steps.map((step) => (
          <li key={step.href} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 text-sm last:border-0 sm:px-5">
            {step.done ? (
              <Check aria-hidden="true" className="size-5 shrink-0 text-success" />
            ) : (
              <Circle aria-hidden="true" className="size-5 shrink-0 text-line-strong" />
            )}
            <div className="min-w-0 flex-1">
              <p className={cn("font-semibold", step.done && "font-medium text-muted")}>
                {step.title}
                {step.done && <span className="sr-only"> (done)</span>}
              </p>
              {!step.done && <p className="text-muted">{step.text}</p>}
            </div>
            {!step.done && (
              <ButtonLink size="sm" variant={step === left[0] ? "primary" : "secondary"} href={step.href}>
                {step.action}
              </ButtonLink>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Week() {
  const { workspace } = useSession();
  const to = todayIn(workspace.timezone, useNow(60_000));
  const { data, error, reload } = useApi<Analytics>("/analytics", { params: { from: addDays(to, -6), to } });
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold">Last 7 days</h2>
        <Link href="/analytics" className={cn(LINK, "text-sm")}>
          See all analytics
        </Link>
      </div>
      {error && !data ? (
        <div className="rounded-lg border border-line bg-surface">
          <ErrorState error={error} onRetry={reload} />
        </div>
      ) : (
        <>
          <StatGroup>
            {data ? (
              <>
                <Stat label="Conversations" value={formatNumber(data.summary.conversations)} change={relativeChange(data.summary.conversations, data.previous.conversations)} hint={before(data.previous.conversations)} />
                <Stat
                  label="Solved by the chatbot"
                  value={data.summary.resolution_rate === null ? <NoData /> : formatPercent(data.summary.resolution_rate)}
                  hint={previousRate(data.previous.resolution_rate, "the week before")}
                />
                <Stat label="New leads" value={formatNumber(data.summary.leads)} change={relativeChange(data.summary.leads, data.previous.leads)} hint={before(data.previous.leads)} />
                <Stat label="New tickets" value={formatNumber(data.summary.tickets)} change={relativeChange(data.summary.tickets, data.previous.tickets)} lowerIsBetter hint={before(data.previous.tickets)} />
              </>
            ) : (
              ["Conversations", "Solved by the chatbot", "New leads", "New tickets"].map((label) => (
                <Stat key={label} label={label} value={<Skeleton className="h-8 w-16" />} />
              ))
            )}
          </StatGroup>
          {data && (
            <div className="rounded-lg border border-line bg-surface px-4 py-4 sm:px-5">
              <UsageMeter usage={data.usage} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

const before = (count: number) => `${count === 0 ? "None" : formatNumber(count)} the week before`;

function NoData() {
  return <span className="text-lg text-muted">No data yet</span>;
}

function LatestLeads() {
  const { data, error, reload } = useApi<Paginated<Lead>>("/leads", { params: { page_size: 5 } });
  const now = useNow();
  return (
    <Panel title="Latest leads" flush actions={<PanelLink href="/leads" />}>
      <PanelList data={data} error={error} reload={reload} empty="When a visitor leaves contact details, they appear here.">
        {(lead) => (
          <Item key={lead.id} href={`/leads?id=${lead.id}`} title={lead.name} detail={lead.interest ?? lead.email} iso={lead.created_at} now={now} badge={<StatusPill kind="lead" status={lead.status} />} />
        )}
      </PanelList>
    </Panel>
  );
}

function LatestTickets() {
  const { data, error, reload } = useApi<Paginated<Ticket>>("/tickets", { params: { page_size: 5 } });
  const now = useNow();
  return (
    <Panel title="Latest tickets" flush actions={<PanelLink href="/tickets" />}>
      <PanelList data={data} error={error} reload={reload} empty="When a visitor reports a problem, a ticket appears here.">
        {(ticket) => (
          <Item
            key={ticket.id}
            href={`/tickets?id=${ticket.id}`}
            title={ticket.title}
            detail={[ticket.reference, ticket.requester.name ?? ticket.requester.email].filter(Boolean).join(", ")}
            iso={ticket.created_at}
            now={now}
            badge={<StatusPill kind="ticket" status={ticket.status} />}
          />
        )}
      </PanelList>
    </Panel>
  );
}

function Gaps() {
  const { can } = useSession();
  const { data, error, reload } = useApi<Paginated<KnowledgeGap>>("/knowledge/gaps", { params: { status: "open", page_size: 5 } });
  return (
    <Panel
      title="Questions your chatbot could not answer"
      description="Add an answer once and it knows it from then on."
      flush
      actions={<PanelLink href="/knowledge?tab=gaps" label={can("edit_knowledge") ? "Add answers" : "See all"} />}
    >
      <PanelList data={data} error={error} reload={reload} empty="There are no open questions. New ones appear here when a visitor asks something your knowledge does not cover.">
        {(gap) => (
          <li key={gap.id} className="flex items-baseline justify-between gap-4 border-b border-line px-4 py-3 text-sm last:border-0 sm:px-5">
            <span className="min-w-0 break-words">{gap.topic}</span>
            <span className="tnum shrink-0 text-muted">{plural(gap.count, "time")}</span>
          </li>
        )}
      </PanelList>
    </Panel>
  );
}

function PanelLink({ href, label = "See all" }: { href: string; label?: string }) {
  return (
    <Link href={href} className={cn(LINK, "text-sm")}>
      {label}
    </Link>
  );
}

interface PanelListProps<T> {
  data: Paginated<T> | undefined;
  error: ApiError | undefined;
  reload: () => void;
  empty: string;
  children: (item: T) => ReactNode;
}

function PanelList<T>({ data, error, reload, empty, children }: PanelListProps<T>) {
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <SkeletonRows rows={3} />;
  if (data.items.length === 0) return <p className="px-4 py-6 text-sm text-muted sm:px-5">{empty}</p>;
  return <ul>{data.items.map(children)}</ul>;
}

interface ItemProps {
  href: string;
  title: string;
  detail: string | null;
  iso: string;
  now: Date;
  badge?: ReactNode;
}

function Item({ href, title, detail, iso, now, badge }: ItemProps) {
  return (
    <li className="relative flex items-center gap-4 border-b border-line px-4 py-3 text-sm last:border-0 hover:bg-hover sm:px-5">
      <div className="min-w-0 flex-1">
        <Link href={href} className="block truncate font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus">
          {title}
        </Link>
        {detail && <p className="truncate text-muted">{detail}</p>}
      </div>
      <div className="grid shrink-0 justify-items-end gap-1">
        {badge}
        <time dateTime={iso} title={formatDateTime(iso)} className="text-xs text-subtle">
          {formatRelative(iso, now)}
        </time>
      </div>
    </li>
  );
}

function Retry({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={LINK}>
      Try again
    </button>
  );
}
