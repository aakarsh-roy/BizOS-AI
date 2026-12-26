"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { TestChat } from "@/components/chat/test-chat";
import { isWorking } from "@/components/knowledge/source-item";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import type { ChatbotResponse, Paginated, Source } from "@/types";
import { StepLayout } from "./step-layout";

export function TestStep({ onNext, onAddKnowledge }: { onNext: () => void; onAddKnowledge: () => void }) {
  const [answers, setAnswers] = useState(0);
  const { data, error, reload } = useApi<ChatbotResponse>("/chatbot", { revalidateOnFocus: false });
  const { data: sources } = useApi<Paginated<Source>>("/knowledge/sources", {
    refreshInterval: (latest) => (latest?.items.some(isWorking) ? 3000 : 0),
  });

  return (
    <StepLayout
      title="Ask it what your customers ask"
      description="Only you can see this chat. The numbers in an answer show which page or file it came from."
      actions={
        <Button size="lg" variant={answers > 0 ? "primary" : "secondary"} onClick={onNext}>
          {answers > 0 ? "Looks good, continue" : "Skip testing"} <ArrowRight aria-hidden="true" />
        </Button>
      }
    >
      {data?.engine.mode === "basic" && (
        <Notice title="Basic answers are on">
          No AI service is connected yet, so answers are short passages from your own content. They read more naturally
          once your administrator connects one.
        </Notice>
      )}
      {sources?.items.some(isWorking) && (
        <Notice>Your content is still being read. Answers get better as it finishes.</Notice>
      )}
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <SkeletonRows />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-10">
          <TestChat
            chatbot={data.chatbot}
            onAnswered={() => setAnswers((count) => count + 1)}
            className="h-[min(34rem,70dvh)]"
          />
          <div className="grid gap-5 text-sm">
            <div>
              <h2 className="text-base font-semibold">Three things to try</h2>
              <ul className="mt-2 grid gap-2.5 text-muted">
                <li>A question your website answers, like delivery or opening hours.</li>
                <li>A question it doesn&apos;t answer. It should say so and offer to take a message.</li>
                <li>A question in another language your customers use.</li>
              </ul>
            </div>
            <div>
              <h2 className="text-base font-semibold">Something wrong?</h2>
              <p className="mt-1 text-muted">Type the right answer once and it will use it from then on.</p>
              <Button size="sm" variant="secondary" onClick={onAddKnowledge} className="mt-2.5">
                Add an answer
              </Button>
            </div>
          </div>
        </div>
      )}
    </StepLayout>
  );
}
