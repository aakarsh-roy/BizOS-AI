"use client";

import { MessageSquareText, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useSession } from "@/components/app/session";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog, Sheet } from "@/components/ui/dialog";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import type { ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { RecordSource } from "@/types";

const ORIGIN: Record<RecordSource, string> = {
  chatbot: "Saved by the chatbot",
  form: "Sent with the contact form",
  manual: "Added by your team",
};

interface RecordSheetProps {
  /** "lead" or "ticket", as shown in sentences. */
  noun: string;
  title: string;
  record: { source: RecordSource; created_at: string; conversation_id: string | null } | undefined;
  error: ApiError | undefined;
  /** True while typed text is not saved yet. Closing then asks first. */
  isDirty: () => boolean;
  onRetry: () => void;
  onDelete: () => Promise<unknown>;
  onClose: (deleted: boolean) => void;
  children: ReactNode;
}

/** The frame around the details of a lead or a ticket. */
export function RecordSheet({ noun, title, record, error, isDirty, onRetry, onDelete, onClose, children }: RecordSheetProps) {
  const { can } = useSession();
  const toast = useToast();
  const [asking, setAsking] = useState<"delete" | "discard" | null>(null);
  const missing = error?.status === 404;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (open) return;
        if (isDirty()) setAsking("discard");
        else onClose(false);
      }}
      title={record ? title : missing ? `This ${noun} is not here` : `Opening the ${noun}`}
      description={record && `${ORIGIN[record.source]} on ${formatDateTime(record.created_at)}`}
      footer={
        record &&
        can("delete_records") && (
          <Button variant="ghost" className="mr-auto text-danger hover:text-danger" onClick={() => setAsking("delete")}>
            <Trash2 aria-hidden="true" /> Delete {noun}
          </Button>
        )
      }
    >
      {error && !record ? (
        <ErrorState
          error={error}
          title={missing ? `This ${noun} is not here any more` : undefined}
          onRetry={missing ? undefined : onRetry}
        />
      ) : !record ? (
        <div role="status" className="grid gap-4">
          <span className="sr-only">Loading</span>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <div className="grid gap-7">
          {record.conversation_id && (
            <ButtonLink variant="secondary" size="sm" href={`/inbox?id=${record.conversation_id}`} className="justify-self-start">
              <MessageSquareText aria-hidden="true" /> Open the conversation
            </ButtonLink>
          )}
          {children}
        </div>
      )}
      <ConfirmDialog
        open={asking === "delete"}
        onOpenChange={() => setAsking(null)}
        title={`Delete this ${noun}?`}
        confirmLabel={`Delete ${noun}`}
        onConfirm={async () => {
          await onDelete();
          toast.success(`${noun[0].toUpperCase()}${noun.slice(1)} deleted`);
          onClose(true);
        }}
      >
        {title} and its notes are deleted for your whole team. This cannot be undone.
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === "discard"}
        onOpenChange={() => setAsking(null)}
        title="Leave without saving?"
        confirmLabel="Leave without saving"
        onConfirm={() => onClose(false)}
      >
        You changed the details of this {noun}. The changes are lost if you leave now.
      </ConfirmDialog>
    </Sheet>
  );
}
