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
    script.onload = () => setState("ready");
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
        <li>“How do I add this to my Shopify store?”</li>
        <li>“What happens when it doesn&apos;t know the answer?”</li>
        <li>The first question again, in another language.</li>
        <li>Something it can&apos;t know, like tomorrow&apos;s weather.</li>
      </ul>
      {state !== "ready" && (
        <button type="button" disabled={state === "loading"} onClick={start} className={buttonClassName}>
          <MessageCircle aria-hidden="true" /> {state === "loading" ? "Starting the demo" : "Start the demo"}
        </button>
      )}
      <p role="status" className="text-sm font-medium not-empty:mt-3">
        {state === "ready" && "The chat button is now in the corner of this page. Open it and ask something."}
        {state === "failed" && "The demo didn't load. Check your connection and try again."}
      </p>
    </div>
  );
}
