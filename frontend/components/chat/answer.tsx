"use client";

import { BookOpen, ExternalLink, FileText, Globe } from "lucide-react";
import { useId, useMemo, useState } from "react";
import Markdown from "react-markdown";
import { cn } from "@/lib/utils";
import type { Citation } from "@/types";
import { CitationMark } from "./chat-frame";

const ICONS = { file: FileText, website: Globe, answer: BookOpen };

interface AnswerProps {
  text: string;
  sources: Citation[];
  /** While text is arriving, marks are shown before their sources are known. */
  streaming?: boolean;
}

/** A chatbot answer: formatted text, numbered marks, and the sources behind them. */
export function Answer({ text, sources, streaming }: AnswerProps) {
  const [open, setOpen] = useState<number | null>(null);
  const id = useId();
  const numbers = useMemo(() => new Set(sources.map((source) => source.n)), [sources]);

  // "[1]" becomes a link the renderer below recognises. Marks without a source are dropped at the end.
  const marked = useMemo(
    () =>
      text.replace(/\s?\[(\d{1,2})\](?!\()/g, (_, n: string) =>
        numbers.has(Number(n)) || streaming ? `[${n}](#source-${n})` : "",
      ),
    [text, numbers, streaming],
  );
  const current = sources.find((source) => source.n === open);

  return (
    <>
      <div className="answer">
        <Markdown
          disallowedElements={["img"]}
          components={{
            a: ({ href, children }) => {
              const n = Number(/^#source-(\d+)$/.exec(href ?? "")?.[1]);
              if (!n) {
                return (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                );
              }
              if (!numbers.has(n)) return <CitationMark n={n} />;
              return (
                <button
                  type="button"
                  aria-label={`Source ${n}`}
                  aria-expanded={open === n}
                  onClick={() => setOpen(open === n ? null : n)}
                  className="-mx-0.5 -my-1 inline-grid min-h-6 min-w-6 place-items-center align-middle"
                >
                  <CitationMark n={n} />
                </button>
              );
            },
          }}
        >
          {marked}
        </Markdown>
      </div>
      {sources.length > 0 && (
        <div className="mt-2.5 border-t border-line pt-2">
          <ul className="flex flex-wrap gap-1.5" aria-label="Sources">
            {sources.map((source) => {
              const Icon = ICONS[source.type];
              return (
                <li key={source.n} className="min-w-0">
                  <button
                    type="button"
                    aria-expanded={open === source.n}
                    aria-controls={`${id}-source`}
                    onClick={() => setOpen(open === source.n ? null : source.n)}
                    className={cn(
                      "flex h-7 max-w-full items-center gap-1.5 rounded-sm border border-line bg-surface px-2 text-xs font-medium text-muted hover:text-ink",
                      open === source.n && "border-line-strong text-ink",
                    )}
                  >
                    <span className="tnum font-semibold">{source.n}</span>
                    <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className="truncate">{source.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div id={`${id}-source`}>
            {current && (
              <div className="mt-2 border-l-2 border-line-strong pl-2.5 text-sm text-muted">
                <p>{current.excerpt}</p>
                {current.url && (
                  <a
                    href={current.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 font-medium text-primary-text underline underline-offset-2"
                  >
                    Open page <ExternalLink aria-hidden="true" className="size-3.5" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
