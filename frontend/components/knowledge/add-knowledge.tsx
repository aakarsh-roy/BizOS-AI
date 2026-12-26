"use client";

import { BookOpen, FileText, Globe } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useSession } from "@/components/app/session";
import { RadioCards } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import type { SourceType } from "@/types";
import { AnswerForm } from "./answer-form";
import { FileDrop } from "./file-drop";
import { WebsiteForm } from "./website-form";

const WAYS: { value: SourceType; label: string; hint: string; icon: ReactNode }[] = [
  { value: "website", label: "Website", hint: "Read your pages", icon: <Globe /> },
  { value: "file", label: "Files", hint: "Price lists, policies", icon: <FileText /> },
  { value: "answer", label: "Written answer", hint: "Type it yourself", icon: <BookOpen /> },
];

interface AddKnowledgeProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}

export function AddKnowledge({ open, onOpenChange, onAdded }: AddKnowledgeProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add knowledge" description="Your chatbot answers only from what you add here.">
      <AddBody
        onAdded={onAdded}
        onDone={() => {
          onAdded();
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}

function AddBody({ onAdded, onDone }: { onAdded: () => void; onDone: () => void }) {
  const { workspace } = useSession();
  const toast = useToast();
  const [way, setWay] = useState<SourceType>("website");
  return (
    <div className="grid gap-6">
      <RadioCards legend="What do you want to add?" hideLegend options={WAYS} value={way} onChange={setWay} />
      {way === "website" && (
        <WebsiteForm
          plan={workspace.plan}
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
          onAdded={() => {
            toast.success("Answer added");
            onDone();
          }}
        />
      )}
    </div>
  );
}
