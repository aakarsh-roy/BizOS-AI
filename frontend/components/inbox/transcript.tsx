"use client";

import { ArrowDown, CircleHelp, Hand, ThumbsDown, ThumbsUp, Ticket as TicketIcon, UserRoundCheck } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Answer } from "@/components/chat/answer";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { noteForTeam } from "@/lib/inbox";
import type { Outgoing } from "@/lib/replies";
import { cn } from "@/lib/utils";
import type { ChatAction, Lead, Message, Ticket } from "@/types";

const NEAR_END_PX = 80;

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

interface TranscriptProps {
  messages: Message[];
  outgoing: Outgoing[];
  tickets: Ticket[];
  leads: Lead[];
  visitor: string;
  botName: string;
  /** Where to teach the chatbot a missing answer. Null for people who cannot. */
  answerHref: string | null;
  onRetry: (item: Outgoing) => void;
  onDiscard: (item: Outgoing) => void;
}

/** The whole chat from the team's side: the visitor on the left, us on the right. */
export function Transcript({ messages, outgoing, tickets, leads, visitor, botName, answerHref, onRetry, onDiscard }: TranscriptProps) {
  const scroller = useRef<HTMLDivElement>(null);
  // Null while following the end. Otherwise the last message that was there when the person scrolled up.
  const [heldAt, setHeldAt] = useState<string | null>(null);
  const following = heldAt === null;
  const lastId = messages.at(-1)?.id ?? null;
  const fresh = following ? 0 : messages.slice(messages.findIndex(({ id }) => id === heldAt) + 1).filter(({ role }) => role !== "system").length;

  const toEnd = () => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  };

  useLayoutEffect(() => {
    if (following) toEnd();
  }, [following, messages, outgoing]);

  // Also when the keyboard opens or the reply box grows.
  useEffect(() => {
    if (!following) return;
    const observer = new ResizeObserver(toEnd);
    if (scroller.current) observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [following]);

  const onScroll = () => {
    const box = scroller.current;
    if (!box) return;
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END_PX;
    setHeldAt((current) => (atEnd ? null : (current ?? lastId)));
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        onScroll={onScroll}
        role="log"
        aria-label="Messages"
        tabIndex={0}
        className="h-full overflow-y-auto overscroll-contain px-4 py-5 focus-visible:-outline-offset-2 sm:px-5"
      >
        <div className="mx-auto grid max-w-3xl gap-4">
          {messages.map((message, index) => {
            const previous = messages[index - 1];
            const newDay = !previous || dayLabel(previous.created_at) !== dayLabel(message.created_at);
            return (
              <Fragment key={message.id}>
                {newDay && (
                  <p className="flex items-center gap-3 text-xs text-subtle before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
                    {dayLabel(message.created_at)}
                  </p>
                )}
                {message.role === "system" ? (
                  <p className="text-center text-sm text-muted">
                    {noteForTeam(message.text)} <Time iso={message.created_at} />
                  </p>
                ) : (
                  <Entry
                    message={message}
                    author={message.role === "visitor" ? visitor : message.role === "bot" ? botName : (message.author ?? "Team")}
                    tickets={tickets}
                    leads={leads}
                    answerHref={answerHref}
                  />
                )}
              </Fragment>
            );
          })}
          {outgoing.map((item) => (
            <Line key={item.key} side="right" author="You" meta={item.error ? "Not sent" : "Sending"} tone="team" faded={!item.error}>
              <p dir="auto" className="whitespace-pre-wrap">{item.text}</p>
              {item.error && (
                <div role="alert" className="mt-2 border-t border-danger-line pt-2 text-danger">
                  <p>{item.error}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => onRetry(item)}>
                      Send again
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onDiscard(item)}>
                      Discard
                    </Button>
                  </div>
                </div>
              )}
            </Line>
          ))}
        </div>
      </div>
      {!following && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <Button
            size="sm"
            variant={fresh > 0 ? "primary" : "secondary"}
            className="pointer-events-auto shadow-float"
            onClick={() => {
              setHeldAt(null);
              toEnd();
            }}
          >
            <ArrowDown aria-hidden="true" />
            {fresh > 0 ? (fresh === 1 ? "1 new message" : `${fresh} new messages`) : "Latest messages"}
          </Button>
        </div>
      )}
    </div>
  );
}

function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className="text-xs whitespace-nowrap text-subtle">
      {timeLabel(iso)}
    </time>
  );
}

interface LineProps {
  side: "left" | "right";
  author: string;
  meta: ReactNode;
  tone: "visitor" | "bot" | "team";
  faded?: boolean;
  below?: ReactNode;
  children: ReactNode;
}

function Line({ side, author, meta, tone, faded, below, children }: LineProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", side === "right" ? "items-end" : "items-start")}>
      <p className="flex max-w-full items-baseline gap-2 text-sm">
        <span className="truncate font-semibold">{author}</span>
        <span className="shrink-0 text-xs text-subtle">{meta}</span>
      </p>
      <div
        className={cn(
          "max-w-[min(90%,36rem)] min-w-0 rounded-lg border px-3.5 py-2.5 text-sm",
          tone === "visitor" && "rounded-tl-xs border-line bg-sunken",
          tone === "bot" && "rounded-tr-xs border-line bg-surface",
          tone === "team" && "rounded-tr-xs border-info-line bg-info-soft",
          faded && "opacity-70",
        )}
      >
        {children}
      </div>
      {below}
    </div>
  );
}

const MARK = "inline-flex min-h-6 items-center gap-1.5 text-sm text-muted [&_svg]:size-4 [&_svg]:shrink-0";
const MARK_LINK = "font-medium text-primary-text underline underline-offset-2";

function Entry({
  message,
  author,
  tickets,
  leads,
  answerHref,
}: {
  message: Message;
  author: string;
  tickets: Ticket[];
  leads: Lead[];
  answerHref: string | null;
}) {
  const bot = message.role === "bot";
  const actions = message.actions ?? [];
  const marks = bot && (message.answered === false || message.feedback || actions.length > 0);
  return (
    <Line
      side={message.role === "visitor" ? "left" : "right"}
      author={author}
      meta={<Time iso={message.created_at} />}
      tone={message.role === "visitor" ? "visitor" : bot ? "bot" : "team"}
      below={
        marks && (
          <ul aria-label="About this answer" className="flex max-w-full flex-wrap justify-end gap-x-4 gap-y-0.5">
            {message.answered === false && (
              <li className={MARK}>
                <CircleHelp aria-hidden="true" />
                Not answered
                {answerHref && (
                  <Link href={answerHref} className={MARK_LINK}>
                    Add the answer
                  </Link>
                )}
              </li>
            )}
            {actions.map((action, index) => (
              <li key={index} className={MARK}>
                <ActionMark action={action} tickets={tickets} leads={leads} />
              </li>
            ))}
            {message.feedback && (
              <li className={MARK}>
                {message.feedback === "up" ? <ThumbsUp aria-hidden="true" /> : <ThumbsDown aria-hidden="true" />}
                {message.feedback === "up" ? "Visitor found this helpful" : "Visitor did not find this helpful"}
              </li>
            )}
          </ul>
        )
      }
    >
      {bot ? <Answer text={message.text} sources={message.sources ?? []} /> : <p dir="auto" className="whitespace-pre-wrap">{message.text}</p>}
    </Line>
  );
}

function ActionMark({ action, tickets, leads }: { action: ChatAction; tickets: Ticket[]; leads: Lead[] }) {
  if (action.type === "ticket_created") {
    const ticket = tickets.find(({ reference }) => reference === action.reference);
    return (
      <>
        <TicketIcon aria-hidden="true" />
        {ticket ? (
          <Link href={`/tickets?id=${ticket.id}`} className={MARK_LINK}>
            Ticket {ticket.reference}
          </Link>
        ) : (
          <span>{action.reference ? `Ticket ${action.reference}` : "Ticket"} created</span>
        )}
      </>
    );
  }
  if (action.type === "lead_saved") {
    return (
      <>
        <UserRoundCheck aria-hidden="true" />
        {leads[0] ? (
          <Link href={`/leads?id=${leads[0].id}`} className={MARK_LINK}>
            Contact details saved
          </Link>
        ) : (
          <span>Contact details saved</span>
        )}
      </>
    );
  }
  return (
    <>
      <Hand aria-hidden="true" />
      <span>Asked for a person</span>
    </>
  );
}
