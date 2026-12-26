import { FileText, Globe } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { CountBadge, StatusPill } from "@/components/ui/badge";
import { Bubble, ChatFrame, CitationMark } from "@/components/chat/chat-frame";
import type { ConversationStatus } from "@/types";

const DESK: { name: string; text: string; time: string; status: ConversationStatus }[] = [
  { name: "Farah K.", text: "I need 40 sarees for a wedding, can someone call me?", time: "2 min", status: "waiting" },
  { name: "Visitor from Pune", text: "Can I return a kurta if it doesn't fit?", time: "6 min", status: "bot" },
  { name: "Joseph M.", text: "Thanks, I'll come by on Saturday.", time: "1 h", status: "human" },
];

/** An example shop, drawn with the same parts as the product itself. */
export function HeroScene() {
  return (
    <figure className="relative">
      <figcaption className="sr-only">
        Example: the chatbot answers a delivery question with its sources, while the owner&apos;s inbox shows one visitor
        waiting for a person.
      </figcaption>
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] sm:items-end sm:gap-0">
        <div className="rounded-lg border border-line bg-surface max-sm:order-2 sm:mb-10 sm:-mr-8 sm:pr-8 lg:mb-14">
          <div className="flex h-11 items-center gap-2 border-b border-line px-4 text-sm font-semibold">
            Inbox <CountBadge count={1} label="waiting" />
          </div>
          {DESK.map((row) => (
            <div key={row.name} className="flex gap-3 border-b border-line px-4 py-3 last:border-0">
              <Avatar name={row.name} />
              <div className="min-w-0 flex-1 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">{row.name}</span>
                  <span className="tnum shrink-0 text-xs text-subtle">{row.time}</span>
                </div>
                <p className="mb-1.5 line-clamp-2 text-muted">{row.text}</p>
                <StatusPill kind="conversation" status={row.status} />
              </div>
            </div>
          ))}
        </div>
        <ChatFrame name="Meera Handlooms" color="#8c2f39" className="z-10 shadow-float">
          <div className="grid gap-3 p-4">
            <Bubble from="visitor" color="#8c2f39">
              How much is delivery to Pune?
            </Bubble>
            <Bubble from="bot">
              Delivery is free on orders above ₹1,499. Below that it is ₹79.
              <CitationMark n={1} /> Pune usually takes 2 to 3&nbsp;days.
              <CitationMark n={2} />
              <span className="mt-2.5 grid gap-1.5 border-t border-line pt-2 text-xs font-medium text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="tnum font-semibold">1</span> <Globe className="size-3.5" /> Delivery and returns
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="tnum font-semibold">2</span> <FileText className="size-3.5" /> delivery-times.pdf
                </span>
              </span>
            </Bubble>
            <Bubble from="visitor" color="#8c2f39">
              Do you do block printing workshops?
            </Bubble>
            <Bubble from="bot">
              I don&apos;t have information about workshops. Shall I ask someone from the shop to get back to you?
            </Bubble>
          </div>
        </ChatFrame>
      </div>
    </figure>
  );
}
