"use client";

import type { ReactNode } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { Card } from "@/components/ui/card";

interface SnippetBoxProps {
  snippet: string;
  onCopied?: () => void;
  action?: ReactNode;
}

export function SnippetBox({ snippet, onCopied, action }: SnippetBoxProps) {
  return (
    <Card>
      <pre
        tabIndex={0}
        aria-label="Code for your website"
        className="p-4 font-mono text-sm break-all whitespace-pre-wrap focus-visible:-outline-offset-2 sm:p-5"
      >
        {snippet}
      </pre>
      <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3 sm:px-5">
        <CopyButton text={snippet} label="Copy the code" variant="primary" onCopied={onCopied} />
        {action}
      </div>
    </Card>
  );
}
