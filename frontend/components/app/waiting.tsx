"use client";

import { Hand, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { useApi } from "@/hooks/use-api";
import { visitorName } from "@/lib/inbox";
import { cn } from "@/lib/utils";
import type { Conversation, ConversationList } from "@/types";

/** Conversations that were not waiting at the last check. The first check only sets the starting point. */
export function newlyWaiting(before: ReadonlySet<string> | null, now: Conversation[]): string[] {
  return before ? now.filter(({ id }) => !before.has(id)).map(({ id }) => id) : [];
}

/**
 * Visitors who asked for a person. Also checked while the tab is in the
 * background: that is when the number in the tab title is useful.
 */
export function useWaiting() {
  const inInbox = usePathname() === "/inbox";
  const known = useRef<Set<string> | null>(null);
  const [arrived, setArrived] = useState<string[]>([]);
  const { data } = useApi<ConversationList>("/conversations", {
    params: { status: "waiting", page_size: 100 },
    refreshInterval: inInbox ? 5_000 : 15_000,
    refreshWhenHidden: true,
    onSuccess: ({ items }) => {
      const fresh = newlyWaiting(known.current, items);
      known.current = new Set(items.map(({ id }) => id));
      if (fresh.length > 0) setArrived((current) => [...new Set([...current, ...fresh])]);
    },
  });
  const count = data?.counts.waiting ?? 0;
  useTitleCount(count);
  return {
    count,
    /** New ones that nobody has taken or dismissed yet. */
    arrivals: (data?.items ?? []).filter(({ id }) => arrived.includes(id)),
    dismiss: () => setArrived([]),
  };
}

/** "(2) Inbox | Shop" in the browser tab. Pages change the title themselves, so it is kept up to date. */
function useTitleCount(count: number) {
  useEffect(() => {
    const apply = () => {
      const plain = document.title.replace(/^\(\d+\) /, "");
      const title = count > 0 ? `(${count}) ${plain}` : plain;
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [count]);
}

interface WaitingAlertProps {
  arrivals: Conversation[];
  onDismiss: () => void;
}

/** Tells the team on any page that a visitor started waiting. Stays until someone reacts. */
export function WaitingAlert({ arrivals, onDismiss }: WaitingAlertProps) {
  const router = useRouter();
  const open = useSearchParams().get("id");
  const inInbox = usePathname() === "/inbox";
  const people = arrivals.filter(({ id }) => !(inInbox && id === open));
  const first = people[0];
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed inset-x-4 top-16 z-60 flex justify-center md:top-auto md:bottom-20 lg:bottom-6",
        // In the inbox it sits over the list, never over the reply box.
        inInbox ? "md:right-auto md:w-72 lg:left-64 lg:w-76" : "md:left-auto md:w-96 lg:right-8",
      )}
    >
      {first && (
        <div className="pointer-events-auto flex w-full max-w-sm animate-pop items-start gap-3 rounded-md border border-attention-line bg-raised p-3 pr-2 shadow-float">
          <Hand aria-hidden="true" className="mt-1 size-5 shrink-0 text-attention-text" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">
              {people.length > 1
                ? `${people.length} visitors are waiting for a person`
                : first.visitor.name
                  ? `${visitorName(first)} is waiting for a person`
                  : "A visitor is waiting for a person"}
            </p>
            <p className="mt-0.5 truncate text-muted">{first.title}</p>
            <Button
              size="sm"
              variant="attention"
              className="mt-2"
              onClick={() => {
                onDismiss();
                router.push(people.length > 1 ? "/inbox?status=waiting" : `/inbox?id=${first.id}`);
              }}
            >
              {people.length > 1 ? "Open inbox" : "Open chat"}
            </Button>
          </div>
          <IconButton size="sm" label="Dismiss" onClick={onDismiss}>
            <X />
          </IconButton>
        </div>
      )}
    </div>
  );
}
