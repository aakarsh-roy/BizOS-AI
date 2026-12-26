"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useApi } from "@/hooks/use-api";
import { formatRelative } from "@/lib/format";
import type { InstallInfo } from "@/types";

/** Tells the owner whether the chatbot has been seen on a real page. */
export function InstallCheck({ watch }: { watch?: boolean }) {
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const { data, mutate } = useApi<InstallInfo>("/chatbot/install", {
    // After copying, keep looking so the owner sees it turn green by itself.
    refreshInterval: (latest) => (watch && !latest?.last_seen_at ? 5000 : 0),
  });

  const check = async () => {
    setChecking(true);
    await mutate().catch(() => undefined);
    setChecking(false);
    setChecked(true);
  };

  const button = (
    <Button size="sm" variant="secondary" loading={checking} onClick={() => void check()}>
      <RefreshCw aria-hidden="true" /> Check now
    </Button>
  );

  if (data?.last_seen_at) {
    return (
      <Notice tone="success" title="Your chatbot is live" actions={button}>
        We saw it on{" "}
        {data.last_seen_url ? <span className="break-all">{data.last_seen_url}</span> : "your website"}{" "}
        {formatRelative(data.last_seen_at)}.
      </Notice>
    );
  }
  return (
    <Notice title={checked ? "Not seen on your website yet" : "Waiting for your website"} actions={button}>
      {checked
        ? "Open your website in a new tab, reload it once, then check again. If your site uses a cache, clear it first."
        : "After you paste the code, open your website once. This changes when the chatbot loads there."}
    </Notice>
  );
}
