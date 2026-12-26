import { ArrowUp, MessageCircle } from "lucide-react";
import { readableInk } from "@/lib/brand-color";
import { cn } from "@/lib/utils";
import type { Chatbot } from "@/types";
import { Bubble, ChatFrame } from "./chat-frame";

/** A still picture of the chat window that follows the settings as they are typed. */
export function BotPreview({
  chatbot,
  className,
}: {
  chatbot: Pick<Chatbot, "name" | "welcome_message" | "suggested_questions" | "appearance">;
  className?: string;
}) {
  const { color, position, theme, logo_url } = chatbot.appearance;
  const ink = readableInk(color);
  const questions = chatbot.suggested_questions.filter((question) => question.trim());
  return (
    <div className={cn("grid gap-3", className)}>
      <ChatFrame
        name={chatbot.name.trim() || "Your chatbot"}
        color={color}
        logoUrl={logo_url}
        theme={theme}
        footer={
          <div aria-hidden="true" className="flex gap-2 border-t border-line p-3">
            <span className="flex h-10 flex-1 items-center rounded-md border border-line-strong px-3 text-sm text-subtle">
              Type a question
            </span>
            <span className="grid size-10 place-items-center rounded-md" style={{ background: color, color: ink }}>
              <ArrowUp className="size-5" />
            </span>
          </div>
        }
      >
        <div className="grid min-h-56 content-start gap-3 p-4">
          <Bubble from="bot">{chatbot.welcome_message.trim() || "Your welcome message appears here."}</Bubble>
          {questions.length > 0 ? (
            <div className="grid justify-items-start gap-2">
              {questions.map((question, index) => (
                <span key={index} className="rounded-md border border-line-strong/60 px-3 py-1.5 text-sm font-medium">
                  {question}
                </span>
              ))}
            </div>
          ) : (
            <Bubble from="visitor" color={color}>
              Are you open on Sunday?
            </Bubble>
          )}
        </div>
      </ChatFrame>
      <span
        aria-hidden="true"
        className={cn("grid size-13 place-items-center rounded-full", position === "left" ? "justify-self-start" : "justify-self-end")}
        style={{ background: color, color: ink }}
      >
        <MessageCircle className="size-6" />
      </span>
    </div>
  );
}
