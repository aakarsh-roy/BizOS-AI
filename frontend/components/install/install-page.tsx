"use client";

import { Mail } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { NoAccess } from "@/components/app/no-access";
import { useSession } from "@/components/app/session";
import { buttonClass } from "@/components/ui/button-styles";
import { Card, Panel } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import type { ChatbotResponse, InstallInfo } from "@/types";
import { developerMail } from "./developer-mail";
import { InstallCheck } from "./install-check";
import { InstallGuide } from "./install-guide";
import { SnippetBox } from "./snippet-box";

const LINK = "font-medium text-primary-text underline underline-offset-2";

export function InstallPage() {
  const { can } = useSession();
  return (
    <>
      <PageHeader title="Install" description="Paste one line into your website and the chat button appears on every page." />
      {can("install") ? <InstallBody /> : <NoAccess />}
    </>
  );
}

function InstallBody() {
  const [copied, setCopied] = useState(false);
  const { data, error, reload } = useApi<InstallInfo>("/chatbot/install");
  if (error && !data) {
    return (
      <Card>
        <ErrorState error={error} onRetry={reload} />
      </Card>
    );
  }
  if (!data) {
    return (
      <Card>
        <SkeletonRows rows={3} />
      </Card>
    );
  }
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2 lg:gap-8">
      <div className="grid min-w-0 gap-6">
        <section className="grid gap-2.5">
          <h2 className="text-base font-semibold">Your code</h2>
          <SnippetBox
            snippet={data.snippet}
            onCopied={() => setCopied(true)}
            action={
              <a className={buttonClass({ variant: "ghost" })} href={developerMail(data.snippet)}>
                <Mail aria-hidden="true" /> Email it to my developer
              </a>
            }
          />
          <p className="text-sm text-muted">It is safe to share: the code only shows your chat, it gives no access to your workspace.</p>
        </section>
        <InstallCheck watch={copied} />
        <NotShowing />
      </div>
      <InstallGuide />
    </div>
  );
}

function NotShowing() {
  const { data } = useApi<ChatbotResponse>("/chatbot");
  const origins = data?.chatbot.allowed_origins ?? [];
  return (
    <Panel title="If the chat button does not appear">
      <ol className="grid list-decimal gap-3 pl-5 text-sm text-muted marker:font-semibold">
        <li>
          <strong className="font-semibold text-ink">Reload without the cache.</strong> Open your website in a private window. If you use
          a cache plugin or service, clear it there too.
        </li>
        <li>
          <strong className="font-semibold text-ink">Check that the code is on the page.</strong> Right-click your page, choose “View page
          source” and search for “widget.js”. If it is missing, the change was not saved or published.
        </li>
        <li>
          <strong className="font-semibold text-ink">Check where the chat may appear.</strong>{" "}
          {origins.length > 0 ? (
            <>
              It is limited to <span className="break-words text-ink">{origins.join(", ")}</span>.
            </>
          ) : (
            "At the moment it may appear on any website."
          )}{" "}
          <Link href="/chatbot?tab=website" className={LINK}>
            {origins.length > 0 ? "Change the list" : "See this setting"}
          </Link>
        </li>
        <li>
          <strong className="font-semibold text-ink">Pause ad blockers.</strong> Some block every chat button. Your visitors without one
          still see it.
        </li>
        <li>
          <strong className="font-semibold text-ink">Ask your developer about security rules.</strong> A website with a strict content
          security policy must allow scripts and connections from the address in your code.
        </li>
      </ol>
    </Panel>
  );
}
