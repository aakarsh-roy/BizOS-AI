"use client";

import { ArrowUp, RotateCcw, Square } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTestChat, type TestMessage } from "@/hooks/use-test-chat";
import { readableInk } from "@/lib/brand-color";
import { cn } from "@/lib/utils";
import type { Chatbot } from "@/types";
import { Answer } from "./answer";
import { Bubble, ChatFrame } from "./chat-frame";

interface TestChatProps {
  chatbot: Pick<Chatbot, "name" | "welcome_message" | "suggested_questions" | "appearance">;
  /** Called after each complete answer. */
  onAnswered?: () => void;
  className?: string;
}

const ACTIONS = {
  ticket_created: "Ticket created",
  lead_saved: "Contact details saved",
  handoff_requested: "Asked for a person",
};

/** Talk to the chatbot exactly as a visitor would, without filling the inbox. */
export function TestChat({ chatbot, onAnswered, className }: TestChatProps) {
  const { messages, busy, send, stop, retry, reset } = useTestChat({ onAnswered });
  const [draft, setDraft] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const { color, logo_url, theme } = chatbot.appearance;

  // Follow the answer unless the person has scrolled up to read.
  useEffect(() => {
    if (pinned.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, busy]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !draft.trim()) return;
    pinned.current = true;
    send(draft);
    setDraft("");
  };

  const last = messages.at(-1);
  return (
    <ChatFrame
      name={chatbot.name}
      color={color}
      logoUrl={logo_url}
      theme={theme}
      className={className}
      headerAction={
        messages.length > 0 && (
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm px-2 text-xs font-semibold outline-current hover:underline"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" /> Start over
          </button>
        )
      }
      footer={
        <form onSubmit={submit} className="flex gap-2 border-t border-line p-3">
          <div className="min-w-0 flex-1">
            <Input
              aria-label="Your question"
              placeholder="Type a question"
              value={draft}
              maxLength={2000}
              onChange={(event) => setDraft(event.target.value)}
            />
          </div>
          {busy ? (
            <IconButton label="Stop answering" variant="secondary" onClick={stop}>
              <Square className="fill-current" />
            </IconButton>
          ) : (
            <IconButton
              type="submit"
              label="Send"
              disabled={!draft.trim()}
              className="border-transparent hover:opacity-90"
              style={{ background: color, color: readableInk(color) }}
            >
              <ArrowUp />
            </IconButton>
          )}
        </form>
      }
    >
      <div
        ref={list}
        tabIndex={0}
        role="log"
        aria-label="Test conversation"
        onScroll={({ currentTarget: box }) => {
          pinned.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
        }}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 focus-visible:-outline-offset-2"
      >
        <Bubble from="bot">{chatbot.welcome_message}</Bubble>
        {messages.length === 0 && (
          <ul className="flex flex-col items-start gap-2">
            {chatbot.suggested_questions.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  onClick={() => send(question)}
                  className="min-h-8 rounded-md border border-line-strong/60 bg-surface px-3 py-1.5 text-left text-sm font-medium hover:bg-hover"
                >
                  {question}
                </button>
              </li>
            ))}
          </ul>
        )}
        {messages.map((item) => (
          <MessageRow key={item.key} item={item} color={color} onRetry={item === last && !busy ? retry : undefined} />
        ))}
      </div>
    </ChatFrame>
  );
}

function MessageRow({ item, color, onRetry }: { item: TestMessage; color: string; onRetry?: () => void }) {
  if (item.from === "visitor") {
    return (
      <Bubble from="visitor" color={color}>
        <span className="whitespace-pre-wrap">{item.text}</span>
      </Bubble>
    );
  }
  const waiting = item.state === "streaming" && !item.text;
  return (
    <div className="grid gap-1.5">
      {waiting && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <span aria-hidden="true" className="flex gap-1">
            {[0, 1, 2].map((dot) => (
              <span
                key={dot}
                className="size-1.5 animate-pulse rounded-full bg-current"
                style={{ animationDelay: `${dot * 180}ms` }}
              />
            ))}
          </span>
          {item.note ?? "Thinking"}
        </p>
      )}
      {item.text && (
        <Bubble from="bot">
          <Answer text={item.text} sources={item.sources} streaming={item.state === "streaming"} />
        </Bubble>
      )}
      {item.actions.map((action, index) => (
        <p key={index} className="text-xs font-medium text-muted">
          {ACTIONS[action.type]}
          {action.reference && ` (${action.reference})`}
        </p>
      ))}
      {item.state === "stopped" && <p className="text-xs text-muted">You stopped this answer.</p>}
      {(item.state === "failed" || item.state === "stopped") && (
        <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm", item.state === "failed" && "text-danger")}>
          {item.state === "failed" && <p role="alert">{item.note}</p>}
          {onRetry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              <RotateCcw aria-hidden="true" /> Try again
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
