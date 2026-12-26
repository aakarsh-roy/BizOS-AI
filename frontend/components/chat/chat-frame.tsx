import type { ReactNode } from "react";
import { readableInk } from "@/lib/brand-color";
import { cn } from "@/lib/utils";

/*
  How the chat looks to visitors. No state and no client code, so the public
  pages, the live preview and the test chat all draw the same thing.
*/

interface ChatFrameProps {
  name: string;
  /** The chatbot's own colour, not the brand's. */
  color: string;
  logoUrl?: string | null;
  theme?: "light" | "dark" | "auto";
  subtitle?: string;
  headerAction?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function ChatFrame({
  name,
  color,
  logoUrl,
  theme = "auto",
  subtitle = "AI assistant",
  headerAction,
  footer,
  className,
  children,
}: ChatFrameProps) {
  const ink = readableInk(color);
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface text-ink",
        theme === "light" && "theme-light",
        theme === "dark" && "theme-dark",
        className,
      )}
    >
      <div className="flex items-center gap-3 px-4 py-3" style={{ background: color, color: ink }}>
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" className="size-8 rounded-md bg-white object-contain" />
        ) : (
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-md border text-sm font-bold"
            style={{ borderColor: `color-mix(in srgb, ${ink} 35%, transparent)` }}
          >
            {Array.from(name.trim())[0]?.toUpperCase() ?? "?"}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="truncate text-xs">{subtitle}</p>
        </div>
        {headerAction}
      </div>
      {children}
      {footer}
    </div>
  );
}

interface BubbleProps {
  from: "visitor" | "bot" | "agent";
  /** Background of visitor messages. */
  color?: string;
  author?: string;
  className?: string;
  children: ReactNode;
}

export function Bubble({ from, color, author, className, children }: BubbleProps) {
  const visitor = from === "visitor";
  return (
    <div className={cn("flex flex-col gap-1", visitor ? "items-end" : "items-start")}>
      {author && <span className="text-xs text-subtle">{author}</span>}
      <div
        className={cn(
          "max-w-[88%] min-w-0 rounded-lg px-3 py-2 text-sm",
          visitor ? "rounded-br-xs" : "rounded-bl-xs border border-line bg-canvas",
          from === "agent" && "border-info-line bg-info-soft",
          className,
        )}
        style={visitor && color ? { background: color, color: readableInk(color) } : undefined}
      >
        {children}
      </div>
    </div>
  );
}

/** The small numbered mark that ties a statement to its source. */
export function CitationMark({ n }: { n: number }) {
  return (
    <span className="tnum mx-0.5 inline-grid h-4 min-w-4 place-items-center rounded-xs border border-line bg-surface px-0.5 align-text-top text-[0.6875rem] leading-none font-semibold text-muted">
      {n}
    </span>
  );
}
