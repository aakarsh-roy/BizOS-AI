"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSession } from "@/components/app/session";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { api, ApiError, errorMessage, isAbort } from "@/lib/api";
import { mergeMessages } from "@/lib/inbox";
import { replies, type Outgoing } from "@/lib/replies";
import type { Conversation, ConversationDetail, ConversationStatus, Message } from "@/types";

const CHECK_EVERY_MS = 2_500;

export type ConversationChange = "takeover" | "handback" | "close" | "reopen";

/**
 * One open conversation, kept live. New messages are fetched every 2.5 seconds
 * while the tab is visible; the rest of the record is refreshed less often.
 * Use a `key` with the ID, so nothing carries over to the next conversation.
 */
export function useConversation(id: string, onChanged: () => void) {
  const { user } = useSession();
  const toast = useToast();
  const { data, error, reload, mutate } = useApi<ConversationDetail>(`/conversations/${id}`, {
    keepPreviousData: false,
    refreshInterval: 20_000,
  });
  const [extra, setExtra] = useState<Message[]>([]);
  const outgoing = useSyncExternalStore(
    replies.subscribe,
    () => replies.get(id),
    () => replies.get(id),
  );
  const [offline, setOffline] = useState(false);
  const messages = useMemo(() => mergeMessages(extra, data?.messages ?? []), [extra, data]);

  const latest = useRef({ after: undefined as string | undefined, status: undefined as ConversationStatus | undefined, onChanged });
  useEffect(() => {
    latest.current = { after: messages.at(-1)?.id, status: data?.conversation.status, onChanged };
  });
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const fetchNew = useCallback(
    async (signal?: AbortSignal) => {
      const result = await api.get<{ messages: Message[]; status: ConversationStatus }>(`/conversations/${id}/messages`, {
        params: { after: latest.current.after },
        signal,
      });
      return result;
    },
    [id],
  );

  const loaded = data !== undefined;
  useEffect(() => {
    if (!loaded) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const check = async () => {
      clearTimeout(timer);
      // Waiting for our own reply to be stored, so it is never shown twice.
      if (document.visibilityState === "visible" && !replies.sending(id)) {
        try {
          const result = await fetchNew(controller.signal);
          if (controller.signal.aborted) return;
          failures = 0;
          setOffline(false);
          if (!replies.sending(id)) {
            if (result.messages.length > 0) setExtra((current) => mergeMessages(current, result.messages));
            const known = latest.current.after;
            const noted = result.messages.some((message) => message.id !== known && (message.role === "system" || message.actions.length > 0));
            if (result.status !== latest.current.status || noted) {
              reload();
              latest.current.onChanged();
            }
          }
        } catch (failure) {
          if (controller.signal.aborted || isAbort(failure)) return;
          if (failure instanceof ApiError && failure.status === 404) return reload();
          failures += 1;
          if (failures >= 2) setOffline(true);
        }
      }
      timer = setTimeout(check, CHECK_EVERY_MS * Math.min(1 + failures, 6));
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    timer = setTimeout(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchNew, id, loaded, reload]);

  const deliver = useCallback(
    (item: Outgoing) => {
      const run = async () => {
        const done = (message: Message) => {
          setExtra((current) => mergeMessages(current, [message]));
          replies.remove(id, item.key);
        };
        const lastKnown = latest.current.after;
        try {
          const { message } = await api.post<{ message: Message }>(`/conversations/${id}/reply`, { text: item.text });
          done(message);
          if (latest.current.status !== "human") reload();
          latest.current.onChanged();
        } catch (failure) {
          // The connection broke, so the reply may have arrived after all. Look before offering to send it again.
          if (failure instanceof ApiError && failure.status === 0) {
            const stored = await fetchNew()
              .then((result) =>
                result.messages.find(
                  (message) =>
                    message.id !== lastKnown && message.role === "agent" && message.author === user.name && message.text === item.text,
                ),
              )
              .catch(() => undefined);
            if (stored) return done(stored);
          }
          replies.setError(id, item.key, errorMessage(failure));
          if (!open.current) toast.error("A reply was not sent. Open that chat again to send it.");
        }
      };
      replies.enqueue(id, run);
    },
    [fetchNew, id, reload, toast, user.name],
  );

  const send = useCallback(
    (text: string) => deliver(replies.add(id, text)),
    [deliver, id],
  );

  const retry = useCallback(
    (item: Outgoing) => {
      replies.setError(id, item.key, null);
      deliver(item);
    },
    [deliver, id],
  );

  const discard = useCallback((item: Outgoing) => replies.remove(id, item.key), [id]);

  const apply = ({ conversation }: { conversation: Conversation }) => {
    void mutate((current) => (current ? { ...current, conversation } : current), { revalidate: true });
    onChanged();
  };
  const change = useAction((action: ConversationChange) => api.post<{ conversation: Conversation }>(`/conversations/${id}/${action}`), {
    onSuccess: apply,
  });
  const assign = useAction(
    (assigneeId: string) => api.patch<{ conversation: Conversation }>(`/conversations/${id}`, { assignee_id: assigneeId || null }),
    { success: "Assignment saved", onSuccess: apply },
  );

  return { data, error, reload, messages, outgoing, offline, send, retry, discard, change, assign };
}
