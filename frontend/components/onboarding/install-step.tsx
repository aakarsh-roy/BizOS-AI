"use client";

import { Mail } from "lucide-react";
import { useState } from "react";
import { InstallGuide } from "@/components/install/install-guide";
import { InstallCheck } from "@/components/install/install-check";
import { SnippetBox } from "@/components/install/snippet-box";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-styles";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import type { InstallInfo } from "@/types";
import { StepLayout } from "./step-layout";

export function InstallStep({ onFinish }: { onFinish: () => void }) {
  const [copied, setCopied] = useState(false);
  const { data, error, reload } = useApi<InstallInfo>("/chatbot/install");
  const installed = Boolean(data?.last_seen_at);

  return (
    <StepLayout
      title="Put it on your website"
      description="Paste one line into your website and the chat button appears on every page."
      actions={
        <Button size="lg" variant={installed ? "primary" : "secondary"} onClick={onFinish}>
          {installed ? "Open my workspace" : "I'll do this later"}
        </Button>
      }
    >
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <SkeletonRows rows={2} />
      ) : (
        <>
          <SnippetBox
            snippet={data.snippet}
            onCopied={() => setCopied(true)}
            action={
              <a
                className={buttonClass({ variant: "ghost" })}
                href={`mailto:?subject=${encodeURIComponent("Please add our chatbot to the website")}&body=${encodeURIComponent(
                  `Hi,\n\nPlease paste this line just before </body> on every page of our website:\n\n${data.snippet}\n\nThank you!`,
                )}`}
              >
                <Mail aria-hidden="true" /> Email it to my developer
              </a>
            }
          />
          <InstallCheck watch={copied} />
          <InstallGuide />
        </>
      )}
    </StepLayout>
  );
}
