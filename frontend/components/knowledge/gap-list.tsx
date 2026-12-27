"use client";

import { MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import { useSession } from "@/components/app/session";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { GuardedDialog } from "@/components/ui/guarded-dialog";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import type { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import type { KnowledgeGap, Paginated } from "@/types";
import { AnswerForm } from "./answer-form";

interface GapListProps {
  gaps: ReturnType<typeof useApi<Paginated<KnowledgeGap>>>;
  onPage: (page: number) => void;
}

/** Questions the chatbot had no answer for, most asked first. */
export function GapList({ gaps: { data, error, reload }, onPage }: GapListProps) {
  const toast = useToast();
  const [answering, setAnswering] = useState<KnowledgeGap | null>(null);
  const [typed, setTyped] = useState(false);

  // The last question of a page is gone, so that page no longer exists.
  const done = () => {
    if (data && data.items.length === 1 && data.page > 1) onPage(data.page - 1);
    else reload();
  };

  return (
    <Card>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <SkeletonRows />
      ) : data.items.length === 0 ? (
        <EmptyState icon={<MessageCircleQuestion />} title="No unanswered questions">
          When a visitor asks something your chatbot doesn&apos;t know, the question appears here so you can answer it once for everyone.
        </EmptyState>
      ) : (
        <ul>
          {data.items.map((gap) => (
            <GapRow key={gap.id} gap={gap} onAnswer={() => setAnswering(gap)} onDismissed={done} />
          ))}
        </ul>
      )}
      {data && (
        <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={onPage} className="border-t border-line" />
      )}
      <GuardedDialog
        unsaved={typed}
        open={answering !== null}
        onOpenChange={() => setAnswering(null)}
        title="Add an answer"
        description="Your chatbot uses it from the next question on."
      >
        {answering && (
          <AnswerForm
            initial={{ question: answering.topic, answer: "" }}
            submitLabel="Add answer"
            onTyped={setTyped}
            save={(values) => api.post(`/knowledge/gaps/${answering.id}/answer`, values)}
            onAdded={() => {
              toast.success("Answer added");
              setAnswering(null);
              done();
            }}
          />
        )}
      </GuardedDialog>
    </Card>
  );
}

function GapRow({ gap, onAnswer, onDismissed }: { gap: KnowledgeGap; onAnswer: () => void; onDismissed: () => void }) {
  const { can } = useSession();
  const dismiss = useAction(() => api.post(`/knowledge/gaps/${gap.id}/dismiss`), {
    success: "Question dismissed",
    onSuccess: onDismissed,
  });
  const others = gap.examples.filter((example) => example !== gap.topic);
  return (
    <li className="grid gap-3 border-b border-line px-4 py-4 last:border-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-6 sm:px-5">
      <div className="min-w-0">
        <h2 className="font-sans text-base font-semibold break-words">{gap.topic}</h2>
        <p className="tnum mt-0.5 text-sm text-muted">
          Asked {gap.count === 1 ? "once" : `${gap.count} times`}, last {formatRelative(gap.last_asked_at)}
        </p>
        {others.length > 0 && (
          <div className="mt-2 text-sm text-muted">
            <p>Also asked as</p>
            <ul className="mt-0.5 grid list-disc gap-0.5 pl-5">
              {others.map((example) => (
                <li key={example} className="break-words">
                  {example}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {can("edit_knowledge") && (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={onAnswer}>
            Add an answer
          </Button>
          <Button size="sm" variant="ghost" loading={dismiss.pending} onClick={() => void dismiss.run()} aria-label={`Dismiss: ${gap.topic}`}>
            Dismiss
          </Button>
        </div>
      )}
    </li>
  );
}
