"use client";

import { SendHorizontal } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";

const MAX = 4000;
const TALLEST_PX = 160;

/** Unsent text per conversation, so looking at another chat does not lose it. */
const drafts = new Map<string, string>();

interface ComposerProps {
  conversationId: string;
  visitor: string;
  /** Set when a colleague is in this chat: sending moves it to the current user. */
  colleague: string | null;
  autoFocus: boolean;
  onSend: (text: string) => void;
}

export function Composer({ conversationId, visitor, colleague, autoFocus, onSend }: ComposerProps) {
  const [draft, setDraft] = useState(() => drafts.get(conversationId) ?? "");
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) box.current?.focus();
  }, [autoFocus]);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = "0";
    element.style.height = `${Math.min(element.scrollHeight + 2, TALLEST_PX)}px`;
  }, [draft]);

  const change = (text: string) => {
    setDraft(text);
    if (text) drafts.set(conversationId, text);
    else drafts.delete(conversationId);
  };

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    change("");
    box.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter also confirms a word when typing Hindi or Japanese: that must not send.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className="mx-auto max-w-3xl"
    >
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          rows={1}
          aria-label={`Reply to ${visitor}`}
          aria-describedby="composer-hint"
          placeholder="Write a reply"
          enterKeyHint="send"
          maxLength={MAX}
          value={draft}
          onChange={(event) => change(event.target.value)}
          onKeyDown={onKeyDown}
          className="min-h-10 resize-none"
        />
        <Button type="submit" disabled={!draft.trim()}>
          <SendHorizontal aria-hidden="true" />
          <span className="max-sm:sr-only">Send</span>
        </Button>
      </div>
      <p id="composer-hint" className="mt-1.5 text-xs text-subtle">
        {colleague ? `${colleague} is in this chat. If you reply, it moves to you.` : "Enter sends. Shift and Enter starts a new line."}
        {draft.length > MAX - 300 && <span className="tnum"> {MAX - draft.length} characters left.</span>}
      </p>
    </form>
  );
}
