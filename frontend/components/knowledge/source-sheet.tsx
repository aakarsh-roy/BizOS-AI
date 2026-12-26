"use client";

import { Download, ExternalLink, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Problem } from "@/components/app/problem";
import { useSession } from "@/components/app/session";
import { StatusPill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/choice";
import { Sheet } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { formatBytes, formatDateTime, formatRelative, plural } from "@/lib/format";
import type { Resync, Source, SourceDetail } from "@/types";
import { AnswerForm } from "./answer-form";
import { isWorking, ReadingProgress, sourceSummary } from "./source-item";
import { RESYNC_OPTIONS } from "./website-form";

interface SourceSheetProps {
  id: string | null;
  title: string;
  onClose: () => void;
  onChanged: () => void;
  onDelete: (source: Source) => void;
}

/** Everything about one website, file or answer. */
export function SourceSheet({ id, title, onClose, onChanged, onDelete }: SourceSheetProps) {
  const { can } = useSession();
  const { data, error, reload } = useApi<SourceDetail>(id ? `/knowledge/sources/${id}` : null, {
    keepPreviousData: false,
    refreshInterval: (latest) => (latest && isWorking(latest.source) ? 1500 : 0),
    // The list behind the sheet shows the same item.
    onSuccess: onChanged,
  });
  const refresh = useAction(() => api.post(`/knowledge/sources/${id}/resync`), { onSuccess: reload });
  const source = data?.source;
  const editable = can("edit_knowledge");

  return (
    <Sheet
      open={id !== null}
      onOpenChange={() => onClose()}
      title={source?.title ?? title}
      footer={
        source &&
        editable && (
          <>
            <Button variant="ghost" onClick={() => onDelete(source)} className="mr-auto text-danger hover:text-danger">
              <Trash2 aria-hidden="true" /> Delete
            </Button>
            {source.type !== "answer" && (
              <Button variant="secondary" loading={refresh.pending} disabled={isWorking(source)} onClick={() => void refresh.run()}>
                <RefreshCw aria-hidden="true" />
                {source.status === "failed" ? "Try again" : source.type === "website" ? "Refresh now" : "Read it again"}
              </Button>
            )}
          </>
        )
      }
    >
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data || !source ? (
        <SkeletonRows rows={4} />
      ) : (
        <div className="grid gap-6">
          <Status source={source} />
          {source.type === "answer" ? (
            <WrittenAnswer key={source.id} source={source} editable={editable} onSaved={reload} />
          ) : (
            <Facts source={source} />
          )}
          {source.type === "website" && editable && <AutoRefresh source={source} onChanged={reload} />}
          {source.type === "website" && <Pages pages={data.pages} working={isWorking(source)} />}
        </div>
      )}
    </Sheet>
  );
}

function Status({ source }: { source: Source }) {
  if (source.status === "failed") {
    return (
      <Notice tone="danger" title="This could not be read">
        {source.error ?? "Please try again."}
      </Notice>
    );
  }
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3 text-sm text-muted">
        <StatusPill kind="source" status={source.status} />
        <span className="tnum" aria-live="polite">
          {isWorking(source) ? sourceSummary(source) : "Your chatbot uses this in its answers."}
        </span>
      </div>
      <ReadingProgress source={source} />
      {/* A failed refresh keeps the earlier version, so the item is ready and has a message. */}
      {source.error && <Notice>{source.error}</Notice>}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-line py-2.5 last:border-0">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}

function Facts({ source }: { source: Source }) {
  const download = useAction(() => api.download(`/knowledge/sources/${source.id}/file`, source.title));
  return (
    <div className="grid gap-3">
      <dl className="text-sm">
        {source.url && (
          <Fact label="Address">
            <a href={source.url} target="_blank" rel="noreferrer" className="break-all text-primary-text underline underline-offset-2">
              {source.url}
              <ExternalLink aria-hidden="true" className="ml-1 inline size-3.5" />
            </a>
          </Fact>
        )}
        {source.type === "website" && source.page_count > 0 && <Fact label="Pages read">{source.page_count}</Fact>}
        {source.size_bytes !== null && <Fact label="Size">{formatBytes(source.size_bytes)}</Fact>}
        {source.last_synced_at && <Fact label="Last read">{formatDateTime(source.last_synced_at)}</Fact>}
        <Fact label="Added">{formatDateTime(source.created_at)}</Fact>
      </dl>
      {source.type === "file" && (
        <Button size="sm" variant="secondary" loading={download.pending} onClick={() => void download.run()} className="justify-self-start">
          <Download aria-hidden="true" /> Download the original
        </Button>
      )}
    </div>
  );
}

function AutoRefresh({ source, onChanged }: { source: Source; onChanged: () => void }) {
  const toast = useToast();
  const [pending, setPending] = useState<Resync | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  const change = async (resync: Resync) => {
    setPending(resync);
    setFailure(null);
    try {
      await api.patch(`/knowledge/sources/${source.id}`, { resync });
      toast.success(resync === "off" ? "Automatic checks are off" : "Automatic checks are on");
      onChanged();
    } catch (error) {
      setFailure(error);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="grid gap-2">
      <SegmentedControl
        legend="Check for changes"
        hideLegend={false}
        options={RESYNC_OPTIONS}
        value={pending ?? source.resync}
        onChange={(value) => void change(value)}
        disabled={pending !== null}
      />
      <p className="text-sm text-muted">We read the website again on this schedule, so answers follow your changes.</p>
      <Problem error={failure} />
    </div>
  );
}

function Pages({ pages, working }: { pages: SourceDetail["pages"]; working: boolean }) {
  return (
    <section>
      <h3 className="text-sm font-semibold">Pages your chatbot knows</h3>
      {pages.length === 0 ? (
        <p className="mt-1 text-sm text-muted">{working ? "Pages appear here as we read them." : "No page has been read yet."}</p>
      ) : (
        <ul className="mt-2 rounded-md border border-line">
          {pages.map((page) => (
            <li key={page.url} className="border-b border-line px-3 py-2.5 text-sm last:border-0">
              <a href={page.url} target="_blank" rel="noreferrer" className="block font-medium hover:underline">
                {page.title || page.url}
              </a>
              <span className="block truncate text-muted">{page.url}</span>
              <span className="text-muted">{plural(page.section_count, "passage")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function WrittenAnswer({ source, editable, onSaved }: { source: Source; editable: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <AnswerForm
        initial={{ question: source.question ?? source.title, answer: source.answer ?? "" }}
        submitLabel="Save changes"
        save={(values) => api.put(`/knowledge/answers/${source.id}`, values)}
        onAdded={() => {
          toast.success("Answer saved");
          setEditing(false);
          onSaved();
        }}
      />
    );
  }
  return (
    <div className="grid gap-4 text-sm">
      <div>
        <h3 className="text-muted">Question</h3>
        <p className="mt-0.5 font-semibold">{source.question}</p>
      </div>
      <div>
        <h3 className="text-muted">Answer</h3>
        <p className="mt-0.5 whitespace-pre-wrap">{source.answer}</p>
      </div>
      <p className="text-muted">Added {formatRelative(source.created_at)}</p>
      {editable && (
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)} className="justify-self-start">
          <Pencil aria-hidden="true" /> Edit
        </Button>
      )}
    </div>
  );
}
