"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { AnswerForm } from "@/components/knowledge/answer-form";
import { FileDrop } from "@/components/knowledge/file-drop";
import { isWorking, SourceItem } from "@/components/knowledge/source-item";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useApi } from "@/hooks/use-api";
import type { Paginated, Source } from "@/types";
import { StepLayout } from "./step-layout";

export function KnowledgeStep({ onNext }: { onNext: () => void }) {
  const [tab, setTab] = useState("answers");
  const [typed, setTyped] = useState(false);
  const [asking, setAsking] = useState(false);
  const { data, error, reload } = useApi<Paginated<Source>>("/knowledge/sources", {
    refreshInterval: (latest) => (latest?.items.some(isWorking) ? 1500 : 0),
  });
  const sources = data?.items ?? [];
  const website = sources.find((source) => source.type === "website");
  const working = sources.some(isWorking);
  const ready = sources.some((source) => source.status === "ready");

  const reading = website !== undefined && isWorking(website);
  const title = reading
    ? "Reading your website"
    : ready
      ? "Your chatbot can answer questions now"
      : "Teach your chatbot its first answers";
  const description = reading
    ? "This takes a minute or two. You can add more below, or go on while it finishes."
    : website
      ? "Add anything your website doesn't mention, such as holiday hours or how to pay."
      : "Start with the questions customers ask you most. Three or four are enough to try it out.";

  return (
    <StepLayout
      title={title}
      description={description}
      actions={
        <>
          <Button size="lg" onClick={() => (typed ? setAsking(true) : onNext())} className="max-sm:w-full">
            {reading ? "Continue while it reads" : "Continue"} <ArrowRight aria-hidden="true" />
          </Button>
          {!ready && !working && data && (
            <p className="text-sm text-muted">Without any knowledge, it can only take messages for you.</p>
          )}
        </>
      }
    >
      {website?.status === "failed" && !ready && (
        <Notice title="We couldn't read your website">
          Add a few answers yourself or upload a file such as a price list. You can try the website again at any time.
        </Notice>
      )}
      {error && !data ? (
        <Card>
          <ErrorState error={error} onRetry={reload} />
        </Card>
      ) : !data ? (
        <Card>
          <SkeletonRows rows={1} />
        </Card>
      ) : (
        sources.length > 0 && (
          <Card>
            <ul>
              {sources.map((source) => (
                <SourceItem key={source.id} source={source} onChanged={reload} />
              ))}
            </ul>
          </Card>
        )
      )}
      <Panel title={sources.length > 0 ? "Add more" : "Add your first answers"}>
        <Tabs
          label="Ways to add knowledge"
          className="-mt-2"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "answers", label: "Type an answer" },
            { value: "files", label: "Upload files" },
          ]}
        >
          <TabPanel value="answers">
            <AnswerForm onAdded={reload} onTyped={setTyped} />
          </TabPanel>
          <TabPanel value="files">
            <FileDrop onAdded={reload} />
          </TabPanel>
        </Tabs>
      </Panel>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Continue without this answer?"
        confirmLabel="Continue without it"
        onConfirm={onNext}
      >
        You typed an answer but did not add it yet. To keep it, go back and press “Add this answer”.
      </ConfirmDialog>
    </StepLayout>
  );
}
