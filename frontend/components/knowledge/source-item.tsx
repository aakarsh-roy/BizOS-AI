"use client";

import { BookOpen, FileText, Globe, RotateCcw, Trash2 } from "lucide-react";
import { StatusPill } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { formatBytes, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Source, SourceDetail } from "@/types";

export const SOURCE_ICONS = { file: FileText, website: Globe, answer: BookOpen };

export function isWorking(source: Source): boolean {
  return source.status === "queued" || source.status === "processing";
}

/** Progress of one source in plain words. */
export function sourceSummary(source: Source): string {
  if (source.status === "failed") return source.error ?? "We couldn't read this.";
  if (source.status === "queued") return "Starting";
  if (source.status === "processing") {
    if (source.type !== "website") return "Reading the text";
    return source.progress?.total
      ? `Read ${source.progress.done} of ${plural(source.progress.total, "page")}`
      : "Looking for pages";
  }
  if (source.type === "website") return `Read ${plural(source.page_count, "page")}`;
  if (source.type === "file" && source.size_bytes) return formatBytes(source.size_bytes);
  return source.type === "answer" ? "Your own answer" : "Ready to use";
}

/** A bar while a website is being read. */
export function ReadingProgress({ source, className }: { source: Source; className?: string }) {
  if (source.status !== "processing" || source.type !== "website") return null;
  const percent = source.progress?.total ? Math.round((source.progress.done / source.progress.total) * 100) : 0;
  return (
    <span
      role="progressbar"
      aria-label={`Reading ${source.title}`}
      aria-valuenow={percent}
      className={cn("block h-1.5 overflow-hidden rounded-full bg-sunken", className)}
    >
      <span
        className="block h-full bg-primary-text transition-[width] duration-500"
        style={{ width: `${Math.max(percent, 4)}%` }}
      />
    </span>
  );
}

/** A source with live progress and, for websites, the pages found so far. */
export function SourceItem({ source, onChanged }: { source: Source; onChanged: () => void }) {
  const Icon = SOURCE_ICONS[source.type];
  const working = isWorking(source);
  const { data } = useApi<SourceDetail>(source.type === "website" ? `/knowledge/sources/${source.id}` : null, {
    refreshInterval: working ? 1500 : 0,
  });
  const retry = useAction(() => api.post(`/knowledge/sources/${source.id}/resync`), { onSuccess: onChanged });
  const remove = useAction(() => api.delete(`/knowledge/sources/${source.id}`), { onSuccess: onChanged });
  const pages = data?.pages ?? [];

  return (
    <li className="border-b border-line px-4 py-3.5 last:border-0 sm:px-5">
      <div className="flex items-start gap-3">
        <Icon aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{source.title}</p>
          <p className={source.status === "failed" ? "text-sm text-danger" : "tnum text-sm text-muted"} aria-live="polite">
            {sourceSummary(source)}
          </p>
        </div>
        <StatusPill kind="source" status={source.status} />
        {!working && (
          <IconButton label={`Remove ${source.title}`} size="sm" disabled={remove.pending} onClick={() => void remove.run()} className="-my-1">
            <Trash2 />
          </IconButton>
        )}
      </div>
      <ReadingProgress source={source} className="mt-3 ml-7" />
      {pages.length > 0 && (
        <ul className="mt-3 ml-7 flex flex-wrap gap-1.5" aria-label="Pages found">
          {pages.map((page) => (
            <li
              key={page.url}
              className="max-w-48 animate-fade truncate rounded-sm border border-line bg-canvas px-2 py-0.5 text-xs text-muted"
            >
              {page.title || page.url}
            </li>
          ))}
        </ul>
      )}
      {source.status === "failed" && source.type !== "answer" && (
        <Button size="sm" variant="secondary" loading={retry.pending} onClick={() => void retry.run()} className="mt-3 ml-7">
          <RotateCcw aria-hidden="true" /> Try again
        </Button>
      )}
    </li>
  );
}
