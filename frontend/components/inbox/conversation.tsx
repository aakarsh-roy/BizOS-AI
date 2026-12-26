"use client";

import { ArrowLeft, Check, Ellipsis, Hand, PanelRight, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSession } from "@/components/app/session";
import { StatusPill } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog, Sheet } from "@/components/ui/dialog";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { visitorName } from "@/lib/inbox";
import type { ChatbotResponse } from "@/types";
import { Composer } from "./composer";
import { Details } from "./details";
import { Transcript } from "./transcript";
import { useConversation, type ConversationChange } from "./use-conversation";
import { useVisibleArea } from "./use-visible-area";

interface ConversationViewProps {
  id: string;
  onBack: () => void;
  /** Something the list shows has changed. */
  onChanged: () => void;
  onDeleted: () => void;
}

/** One chat. On phones it covers the whole screen, next to the list otherwise. */
export function ConversationView({ id, onBack, onChanged, onDeleted }: ConversationViewProps) {
  const { user, can } = useSession();
  const toast = useToast();
  const { data, error, reload, messages, outgoing, offline, send, retry, discard, change, assign } = useConversation(id, onChanged);
  const { data: bot } = useApi<ChatbotResponse>("/chatbot", { revalidateOnFocus: false });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [joined, setJoined] = useState(false);
  const area = useVisibleArea<HTMLDivElement>();
  const back = useRef<HTMLButtonElement>(null);

  // On phones the list is gone, so the keyboard and screen reader continue here.
  useEffect(() => {
    if (back.current?.offsetParent) back.current.focus({ preventScroll: true });
  }, []);

  const conversation = data?.conversation;
  const name = conversation ? visitorName(conversation) : "";
  const botName = bot?.chatbot.name ?? "Chatbot";
  const status = conversation?.status;
  const test = conversation?.channel === "test";

  const run = (action: ConversationChange) => {
    if (action === "takeover" || action === "reopen") setJoined(true);
    void change.run(action);
  };

  const details = data && (
    <Details detail={data} messageCount={messages.length} assigning={assign.pending} onAssign={(assignee) => void assign.run(assignee)} />
  );

  return (
    <div
      ref={area}
      className="flex min-w-0 flex-1 bg-canvas max-md:fixed max-md:inset-x-0 max-md:top-0 max-md:z-40 max-md:h-dvh"
    >
      <section aria-label={name ? `Chat with ${name}` : "Chat"} className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-line bg-surface py-2 pr-2 pl-2 md:pl-5">
          <IconButton ref={back} label="Back to the list" onClick={onBack} className="md:hidden">
            <ArrowLeft />
          </IconButton>
          {conversation ? (
            <>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-semibold">{name}</h2>
                <p className="truncate text-sm text-muted">{conversation.title}</p>
              </div>
              <span className="max-sm:hidden">
                {test ? <span className="text-sm text-muted">Test chat</span> : <StatusPill kind="conversation" status={conversation.status} />}
              </span>
              <IconButton label="Visitor details" onClick={() => setDetailsOpen(true)} className="xl:hidden">
                <PanelRight />
              </IconButton>
              <Menu
                trigger={
                  <IconButton label="More actions">
                    <Ellipsis />
                  </IconButton>
                }
              >
                {!test && (status === "bot" || status === "waiting") && (
                  <MenuItem icon={<Hand />} onSelect={() => run("takeover")}>
                    Take over
                  </MenuItem>
                )}
                {!test && (status === "human" || status === "waiting") && (
                  <MenuItem icon={<Undo2 />} onSelect={() => run("handback")}>
                    Hand back to the chatbot
                  </MenuItem>
                )}
                {status === "closed" ? (
                  <MenuItem icon={<RotateCcw />} onSelect={() => run("reopen")}>
                    Reopen
                  </MenuItem>
                ) : (
                  <MenuItem icon={<Check />} onSelect={() => run("close")}>
                    Close chat
                  </MenuItem>
                )}
                {can("delete_records") && (
                  <>
                    <MenuSeparator />
                    <MenuItem tone="danger" icon={<Trash2 />} onSelect={() => setDeleting(true)}>
                      Delete chat
                    </MenuItem>
                  </>
                )}
              </Menu>
            </>
          ) : (
            !error && <Skeleton className="w-40" />
          )}
        </header>

        {offline && (
          <p role="status" className="border-b border-line bg-sunken px-4 py-2 text-center text-sm text-muted">
            The connection was lost. Trying again.
          </p>
        )}
        {error && !data ? (
          <ErrorState
            error={error}
            title={error.status === 404 ? "This chat is not here any more" : "This chat didn't load"}
            onRetry={error.status === 404 ? undefined : reload}
            className="flex-1 justify-center"
          />
        ) : !data || !conversation ? (
          <TranscriptSkeleton />
        ) : (
          <>
            <Transcript
              messages={messages}
              outgoing={outgoing}
              tickets={data.tickets}
              leads={data.leads}
              visitor={name}
              botName={botName}
              answerHref={can("edit_knowledge") && !test ? "/knowledge?tab=gaps" : null}
              onRetry={retry}
              onDiscard={discard}
            />
            <footer className="shrink-0 border-t border-line bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
              {test ? (
                <Bar text="A private test chat from your team. No visitor sees it." />
              ) : status === "waiting" ? (
                <Notice
                  tone="attention"
                  title={conversation.visitor.name ? `${name} is waiting for a person` : "This visitor is waiting for a person"}
                  actions={
                    <Button variant="attention" loading={change.pending} onClick={() => run("takeover")}>
                      Take over
                    </Button>
                  }
                >
                  The chatbot stays quiet until you reply or hand the chat back.
                </Notice>
              ) : status === "bot" ? (
                <Bar text="The chatbot answers this visitor.">
                  <Button variant="secondary" loading={change.pending} onClick={() => run("takeover")}>
                    <Hand aria-hidden="true" /> Take over
                  </Button>
                </Bar>
              ) : status === "closed" ? (
                <Bar text="This chat is closed. If the visitor writes again, the chatbot answers.">
                  <Button variant="secondary" loading={change.pending} onClick={() => run("reopen")}>
                    <RotateCcw aria-hidden="true" /> Reopen
                  </Button>
                </Bar>
              ) : (
                <>
                  <Composer
                    conversationId={id}
                    visitor={name}
                    colleague={conversation.assignee && conversation.assignee.id !== user.id ? conversation.assignee.name : null}
                    autoFocus={joined}
                    onSend={send}
                  />
                  <div className="mx-auto mt-2 flex max-w-3xl flex-wrap gap-2">
                    <Button size="sm" variant="secondary" disabled={change.pending} onClick={() => run("handback")}>
                      <Undo2 aria-hidden="true" />
                      <span>
                        Hand back<span className="max-sm:hidden"> to the chatbot</span>
                      </span>
                    </Button>
                    <Button size="sm" variant="secondary" disabled={change.pending} onClick={() => run("close")}>
                      <Check aria-hidden="true" /> Close chat
                    </Button>
                  </div>
                </>
              )}
            </footer>
          </>
        )}
      </section>

      {details && (
        <aside aria-label="Visitor details" className="w-72 shrink-0 overflow-y-auto border-l border-line bg-surface p-5 max-xl:hidden">
          <h2 className="mb-4 text-base font-semibold">Visitor details</h2>
          {details}
        </aside>
      )}
      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen} title="Visitor details">
        {details}
      </Sheet>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this chat?"
        confirmLabel="Delete chat"
        onConfirm={async () => {
          await api.delete(`/conversations/${id}`);
          toast.success("Chat deleted");
          onDeleted();
        }}
      >
        All {messages.length} messages are deleted for you and for the visitor. Leads and tickets from this chat stay. This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}

function Bar({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-10 max-w-3xl items-center justify-between gap-4">
      <p className="text-sm text-muted">{text}</p>
      {children}
    </div>
  );
}

function TranscriptSkeleton() {
  return (
    <div role="status" className="flex-1 p-5">
      <span className="sr-only">Loading</span>
      <div className="mx-auto grid max-w-3xl gap-5">
        <Skeleton className="h-10 w-3/5 rounded-lg" />
        <Skeleton className="ml-auto h-24 w-3/5 rounded-lg" />
        <Skeleton className="h-10 w-2/5 rounded-lg" />
        <Skeleton className="ml-auto h-16 w-1/2 rounded-lg" />
      </div>
    </div>
  );
}
