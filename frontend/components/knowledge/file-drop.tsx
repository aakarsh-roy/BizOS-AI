"use client";

import { AlertCircle, Check, Upload } from "lucide-react";
import { useId, useState } from "react";
import { Problem } from "@/components/app/problem";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessage, isLimit } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Source } from "@/types";

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = /\.(pdf|docx|txt)$/i;

interface Result {
  name: string;
  state: "waiting" | "uploading" | "added" | "failed";
  problem?: string;
}

function problemWith(file: File): string | undefined {
  if (!TYPES.test(file.name)) return "This type can't be read. Use a PDF, Word (.docx) or text file.";
  if (file.size > MAX_BYTES) return "Bigger than 10 MB. Split it or save a smaller copy.";
  if (file.size === 0) return "This file is empty.";
  return undefined;
}

const STATE_TEXT = { waiting: "Waiting", uploading: "Uploading", added: "Added" };

/** Click or drop files. They upload one after another, and each one shows how it went. */
export function FileDrop({ onAdded, className }: { onAdded: (source: Source) => void; className?: string }) {
  const id = useId();
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState<unknown>(null);
  const [over, setOver] = useState(false);

  const upload = async (files: File[]) => {
    if (files.length === 0) return;
    const checked = files.map((file) => ({ file, problem: problemWith(file) }));
    setLimit(null);
    setResults(
      checked.map(({ file, problem }) => ({ name: file.name, state: problem ? "failed" : "waiting", problem })),
    );
    const set = (index: number, change: Partial<Result>) =>
      setResults((current) => current.map((item, at) => (at === index ? { ...item, ...change } : item)));

    setBusy(true);
    let full = false;
    for (const [index, { file, problem }] of checked.entries()) {
      if (problem) continue;
      if (full) {
        set(index, { state: "failed", problem: "Not uploaded." });
        continue;
      }
      set(index, { state: "uploading" });
      try {
        const { source } = await api.upload<{ source: Source }>("/knowledge/files", file);
        set(index, { state: "added" });
        onAdded(source);
      } catch (error) {
        // Every following file would be refused for the same reason.
        full = isLimit(error);
        if (full) setLimit(error);
        set(index, { state: "failed", problem: full ? "Not uploaded." : errorMessage(error) });
      }
    }
    setBusy(false);
  };

  return (
    <div className={cn("grid gap-3", className)}>
      <label
        htmlFor={id}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!busy) void upload(Array.from(event.dataTransfer.files));
        }}
        className={cn(
          "flex min-h-28 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line-strong px-4 py-5 text-center text-sm hover:bg-hover",
          "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
          over && "border-primary-text bg-primary-soft",
        )}
      >
        <input
          id={id}
          type="file"
          multiple
          accept=".pdf,.docx,.txt"
          disabled={busy}
          className="sr-only"
          onChange={(event) => {
            // Copied first: clearing the field empties its live file list.
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void upload(files);
          }}
        />
        <Upload aria-hidden="true" className="mb-1 size-5 text-muted" />
        <span className="font-semibold">{busy ? "Uploading your files" : "Choose files or drop them here"}</span>
        <span className="text-muted">PDF, Word or text, up to 10 MB each</span>
      </label>
      <Problem error={limit} />
      {results.length > 0 && (
        <ul aria-label="Uploaded files" aria-live="polite" className="rounded-md border border-line">
          {results.map((item, index) => (
            <li key={index} className="flex items-start gap-2.5 border-b border-line px-3 py-2.5 text-sm last:border-0">
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
                {item.state === "uploading" && <Spinner />}
                {item.state === "added" && <Check aria-hidden="true" className="size-4 text-success" />}
                {item.state === "failed" && <AlertCircle aria-hidden="true" className="size-4 text-danger" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.name}</span>
                {item.problem && <span className="block text-danger">{item.problem}</span>}
              </span>
              {item.state !== "failed" && <span className="shrink-0 text-muted">{STATE_TEXT[item.state]}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
