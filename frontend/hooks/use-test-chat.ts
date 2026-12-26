"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, isAbort } from "@/lib/api";
import type { ChatAction, Citation, StreamEvent } from "@/types";

export interface TestMessage {
  key: number;
  from: "visitor" | "bot";
  text: string;
  sources: Citation[];
  actions: ChatAction[];
  /** False when the chatbot had no information for this question. */
  answered: boolean | null;
  state: "streaming" | "done" | "stopped" | "failed";
  /** What is happening before the first words arrive. */
  note: string | null;
}

const message = (key: number, from: TestMessage["from"], text: string): TestMessage => ({
  key,
  from,
  text,
  sources: [],
  actions: [],
  answered: null,
  state: from === "bot" ? "streaming" : "done",
  note: null,
});

/** The owner's private chat with the chatbot. It does not appear in the inbox. */
export function useTestChat(options: { onAnswered?: () => void } = {}) {
  const [messages, setMessages] = useState<TestMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const conversation = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const nextKey = useRef(1);
  const onAnswered = useRef(options.onAnswered);
  useEffect(() => {
    onAnswered.current = options.onAnswered;
  });
  useEffect(() => () => controller.current?.abort(), []);

  const answer = useCallback(async (question: string) => {
    const key = nextKey.current++;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    const update = (change: (current: TestMessage) => Partial<TestMessage>) =>
      setMessages((all) => all.map((item) => (item.key === key ? { ...item, ...change(item) } : item)));
    setMessages((all) => [...all, message(key, "bot", "")]);

    let finished = false;
    try {
      const events = api.stream<StreamEvent>(
        "/chat/test",
        { message: question, conversation_id: conversation.current ?? undefined },
        { signal: abort.signal },
      );
      for await (const event of events) {
        if (event.type === "start") conversation.current = event.conversation_id;
        else if (event.type === "status") update(() => ({ note: event.text }));
        else if (event.type === "delta") update((current) => ({ text: current.text + event.text, note: null }));
        else if (event.type === "sources") update(() => ({ sources: event.items }));
        else if (event.type === "action") {
          update((current) => ({ actions: [...current.actions, { type: event.action, reference: event.reference }] }));
        } else if (event.type === "done") {
          finished = true;
          update(() => ({ state: "done", answered: event.answered, note: null }));
          onAnswered.current?.();
        } else if (event.type === "error") {
          finished = true;
          update(() => ({ state: "failed", note: event.message }));
        }
      }
      if (!finished) update(() => ({ state: "failed", note: "The answer was cut off. Please try again." }));
    } catch (error) {
      if (abort.signal.aborted || isAbort(error)) update(() => ({ state: "stopped", note: null }));
      else update(() => ({ state: "failed", note: errorMessage(error) }));
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setBusy(false);
      }
    }
  }, []);

  const send = useCallback(
    (text: string) => {
      const question = text.trim();
      if (!question || controller.current) return;
      setMessages((all) => [...all, message(nextKey.current++, "visitor", question)]);
      void answer(question);
    },
    [answer],
  );

  /** Asks the last question again and replaces the failed answer. */
  const retry = useCallback(() => {
    if (controller.current) return;
    const question = messages.findLast((item) => item.from === "visitor");
    if (!question) return;
    setMessages((all) => all.slice(0, all.findLastIndex((item) => item.from === "visitor") + 1));
    void answer(question.text);
  }, [answer, messages]);

  const stop = useCallback(() => controller.current?.abort(), []);

  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    conversation.current = null;
    setBusy(false);
    setMessages([]);
  }, []);

  return { messages, busy, send, stop, retry, reset };
}
