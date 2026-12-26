"use client";

import { Upload } from "lucide-react";
import { useId, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Source } from "@/types";

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = /\.(pdf|docx|txt)$/i;

function problemWith(file: File): string | null {
  if (!TYPES.test(file.name)) return `${file.name} can't be read. Use a PDF, Word (.docx) or text file.`;
  if (file.size > MAX_BYTES) return `${file.name} is bigger than 10 MB.`;
  if (file.size === 0) return `${file.name} is empty.`;
  return null;
}

/** Click or drop files. Each one uploads at once. */
export function FileDrop({ onAdded, className }: { onAdded: (source: Source) => void; className?: string }) {
  const id = useId();
  const toast = useToast();
  const [uploading, setUploading] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const upload = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      const problem = problemWith(file);
      if (problem) {
        toast.error(problem);
        continue;
      }
      setUploading(file.name);
      try {
        const { source } = await api.upload<{ source: Source }>("/knowledge/files", file);
        onAdded(source);
      } catch (error) {
        toast.error(`${file.name}: ${errorMessage(error)}`);
      }
    }
    setUploading(null);
  };

  return (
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
        if (!uploading) void upload(event.dataTransfer.files);
      }}
      className={cn(
        "flex min-h-28 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line-strong px-4 py-5 text-center text-sm hover:bg-hover",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
        over && "border-primary-text bg-primary-soft",
        className,
      )}
    >
      <input
        id={id}
        type="file"
        multiple
        accept=".pdf,.docx,.txt"
        disabled={uploading !== null}
        className="sr-only"
        onChange={(event) => {
          void upload(event.target.files);
          event.target.value = "";
        }}
      />
      {uploading ? (
        <span role="status" className="flex max-w-full items-center gap-2 font-semibold">
          <Spinner className="shrink-0" /> <span className="truncate">Uploading {uploading}</span>
        </span>
      ) : (
        <>
          <Upload aria-hidden="true" className="mb-1 size-5 text-muted" />
          <span className="font-semibold">Choose files or drop them here</span>
          <span className="text-muted">PDF, Word or text, up to 10 MB each</span>
        </>
      )}
    </label>
  );
}
