"use client";

import { MessagesSquare } from "lucide-react";
import { useEffect, useRef } from "react";
import { EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { useUrlState } from "@/hooks/use-url-state";
import { patchQuery, day, oneOf, pageNumber, text } from "@/lib/url-state";
import { cn } from "@/lib/utils";
import type { ConversationList as ListData } from "@/types";
import { ConversationView } from "./conversation";
import { ConversationList, type InboxFilters } from "./conversation-list";

const SPEC = {
  id: text(40),
  status: oneOf(["bot", "waiting", "human", "closed"]),
  q: text(),
  assignee: text(40),
  channel: oneOf(["test"]),
  from: day(),
  to: day(),
  page: pageNumber(),
};

export function Inbox() {
  const [{ id, page, ...filters }, setState] = useUrlState(SPEC);
  const list = useApi<ListData>("/conversations", { params: { ...filters, page, page_size: 25 }, refreshInterval: 5_000 });

  // Back on the list, the keyboard continues at the chat that was open.
  const left = useRef("");
  useEffect(() => {
    if (id || !left.current) return;
    document.getElementById(`chat-${left.current}`)?.focus();
    left.current = "";
  }, [id]);
  const back = () => {
    left.current = id;
    setState({ id: "" });
  };

  return (
    <div className="flex h-full">
      <ConversationList
        list={list}
        filters={filters}
        onFilter={(patch: Partial<InboxFilters>) => setState({ ...patch, page: "" })}
        onPage={(next) => setState({ page: String(next) })}
        openId={id}
        hrefFor={(next) => `/inbox${patchQuery("", { ...filters, page, id: next })}`}
        onOpen={(next) => {
          if (next !== id) setState({ id: next }, { push: true });
        }}
        className={cn("w-full shrink-0 border-line md:w-80 md:border-r lg:w-[21rem]", id && "max-md:hidden")}
      />
      {id ? (
        <ConversationView
          key={id}
          id={id}
          onBack={back}
          onChanged={list.reload}
          onDeleted={() => {
            setState({ id: "" });
            list.reload();
          }}
        />
      ) : (
        <div className="grid flex-1 place-items-center max-md:hidden">
          <EmptyState icon={<MessagesSquare />} title="Choose a conversation">
            You can read every chat, take over from the chatbot and reply to the visitor here.
          </EmptyState>
        </div>
      )}
    </div>
  );
}
