"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/states";
import { loadWidget } from "@/lib/widget-script";
import { cn } from "@/lib/utils";
import type { PreviewHandle } from "@/widget/src/index";
import type { Chatbot } from "@/types";

interface BotPreviewProps {
  chatbot: Pick<Chatbot, "name" | "welcome_message" | "suggested_questions" | "appearance"> & Partial<Chatbot>;
  /** Shown under the chat when the setting is on. */
  poweredBy?: { text: string; url: string } | null;
  /** Shows what visitors see outside opening hours. */
  away?: boolean;
  /** Adds buttons to look at the closed chat and its greeting. */
  controls?: boolean;
  className?: string;
}

/**
 * The real chat window that visitors get, drawn from settings that are not saved yet.
 * It runs in its own shadow root, so neither side's styles reach the other.
 */
export function BotPreview({ chatbot, poweredBy = null, away = false, controls, className }: BotPreviewProps) {
  const stage = useRef<HTMLDivElement>(null);
  const handle = useRef<PreviewHandle | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  const config = {
    name: chatbot.name.trim() || "Your chatbot",
    welcome_message: chatbot.welcome_message.trim() || "Your welcome message appears here.",
    appearance: chatbot.appearance,
    suggested_questions: chatbot.suggested_questions,
    greeting: chatbot.greeting,
    consent: chatbot.consent,
    actions: chatbot.actions,
    handoff: chatbot.actions?.handoff ?? false,
    booking_url: chatbot.booking_url,
    whatsapp_number: chatbot.whatsapp_number,
    powered_by: poweredBy,
    away: { active: away, message: away ? (chatbot.hours?.away_message ?? "") : "" },
  };
  const latest = useRef(config);
  const text = JSON.stringify(config);
  useEffect(() => {
    latest.current = JSON.parse(text);
    handle.current?.update(latest.current);
  }, [text]);

  useEffect(() => {
    let cancelled = false;
    loadWidget().then(
      (widget) => {
        if (cancelled || !stage.current) return;
        handle.current = widget.preview(stage.current, latest.current);
        setState("ready");
      },
      () => !cancelled && setState("failed"),
    );
    return () => {
      cancelled = true;
      handle.current?.destroy();
      handle.current = null;
    };
  }, [attempt]);

  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-3", className)}>
      <div className="relative h-[min(40rem,calc(100dvh-14rem))] min-h-144">
        <div ref={stage} className="h-full" />
        {state === "loading" && <Skeleton className="absolute inset-0 h-full rounded-xl" />}
        {state === "failed" && (
          <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-center text-sm">
            <p>The preview didn&apos;t load.</p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setState("loading");
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </Button>
          </div>
        )}
      </div>
      {controls && (
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => handle.current?.open()}>
            Show it open
          </Button>
          <Button size="sm" variant="ghost" onClick={() => handle.current?.close()}>
            Show it closed
          </Button>
        </div>
      )}
    </div>
  );
}
