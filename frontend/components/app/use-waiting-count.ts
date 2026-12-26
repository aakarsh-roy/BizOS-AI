"use client";

import { useApi } from "@/hooks/use-api";
import type { ConversationList } from "@/types";

/** Conversations where a visitor is waiting for a person. Checked every 15 seconds. */
export function useWaitingCount(): number {
  const { data } = useApi<ConversationList>("/conversations", {
    params: { status: "waiting", page_size: 1 },
    refreshInterval: 15_000,
  });
  return data?.counts.waiting ?? 0;
}
