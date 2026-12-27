"use client";

import { BookOpen, FileText, Globe } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useSession } from "@/components/app/session";
import { RadioCards } from "@/components/ui/choice";
import { GuardedDialog } from "@/components/ui/guarded-dialog";
import { useToast } from "@/components/ui/toast";
import type { SourceType } from "@/types";
import { AnswerForm } from "./answer-form";
import { FileDrop } from "./file-drop";
import { WebsiteForm } from "./website-form";

const WAYS: { value: SourceType; label: string; hint: string; icon: ReactNode }[] = [
  { value: "website", label: "Website", hint: "Read your pages", icon: <Globe /> },
  { value: "file", label: "Files", hint: "Price lists, policies", icon: <FileText /> },
  { value: "answer", label: "Answer", hint: "Type it yourself", icon: <BookOpen /> },
];

interface AddKnowledgeProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}

export function AddKnowledge({ open, onOpenChange, onAdded }: AddKnowledgeProps) {
  const [typed, setTyped] = useState(false);
  return (
    <GuardedDialog unsaved={typed} open={open} onOpenChange={onOpenChange} title="Add knowledge" description="Your chatbot answers only from what you add here.">
      <AddBody
        onTyped={setTyped}
        onAdded={onAdded}
        onDone={() => {
          onAdded();
          onOpenChange(false);
        }}
      />
    </GuardedDialog>
  );
}

function AddBody({ onAdded, onDone, onTyped }: { onAdded: () => void; onDone: () => void; onTyped: (typed: boolean) => void }) {
  const { workspace } = useSession();
  const toast = useToast();
  const [way, setWay] = useState<SourceType>("website");
  return (
    <div className="grid gap-6">
      <RadioCards legend="What do you want to add?" hideLegend options={WAYS} value={way} onChange={setWay} />
      {way === "website" && (
        <WebsiteForm
          workspace={workspace}
          onAdded={() => {
            toast.success("We started reading your website");
            onDone();
          }}
        />
      )}
      {way === "file" && <FileDrop onAdded={onAdded} />}
      {way === "answer" && (
        <AnswerForm
          submitLabel="Add answer"
          onTyped={onTyped}
          onAdded={() => {
            toast.success("Answer added");
            onDone();
          }}
        />
      )}
    </div>
  );
}
