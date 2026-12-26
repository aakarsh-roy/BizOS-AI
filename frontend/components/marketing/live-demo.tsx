"use client";

import { MessageCircle } from "lucide-react";
import { useState } from "react";

/*
  Uses the same single line a customer pastes. Loaded on request, so the page
  stays light for everyone who does not open the demo. The button style comes from
  the server for the same reason.
*/
export function LiveDemo({ botId, buttonClassName }: { botId: string; buttonClassName: string }) {
  const [state, setState] = useState<"idle" | "loading" | "ready" | "failed">("idle");

  const start = () => {
    setState("loading");
    const script = document.createElement("script");
    script.src = "/widget.js";
    script.async = true;
    script.dataset.bot = botId;
    script.onload = () => {
      setState("ready");
      (window as { BizChat?: { open: () => void } }).BizChat?.open();
    };
    script.onerror = () => {
      script.remove();
      setState("failed");
    };
    document.body.append(script);
  };

  return (
    <div className="rounded-lg border border-line bg-surface p-5 sm:p-6">
      <h3 className="text-base font-semibold">Worth trying</h3>
      <ul className="mt-2 mb-6 grid list-disc gap-1.5 pl-5 text-muted">
        <li>“What does a basic service cost?”</li>
        <li>“Can I return a helmet?”</li>
        <li>Something the shop never wrote about, like tricycles.</li>
        <li>“I want to talk to someone.”</li>
      </ul>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      {state !== "ready" && (
        <button type="button" disabled={state === "loading"} onClick={start} className={buttonClassName}>
          <MessageCircle aria-hidden="true" /> {state === "loading" ? "Starting the demo" : "Start the demo"}
        </button>
      )}
        <a href="/demo-store" target="_blank" className="font-medium text-primary-text underline underline-offset-4">
          See it on the shop&apos;s website
        </a>
      </div>
      <p role="status" className="text-sm font-medium not-empty:mt-3">
        {state === "ready" && "The chat is open in the corner of this page. Ask it something."}
        {state === "failed" && "The demo didn't load. Check your connection and try again."}
      </p>
    </div>
  );
}
