"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-styles";
import { useToast } from "@/components/ui/toast";
import { api, errorMessage } from "@/lib/api";

const MAX_BYTES = 512 * 1024;

/** A file cannot wait for the save bar, so the logo is stored as soon as it is chosen. */
export function LogoField({ url, onChange }: { url: string | null; onChange: (url: string | null) => void }) {
  const id = useId();
  const toast = useToast();
  const [pending, setPending] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: "upload" | "remove", work: () => Promise<string | null>) => {
    setPending(kind);
    setError(null);
    try {
      onChange(await work());
      toast.success(kind === "upload" ? "Logo saved" : "Logo removed");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(null);
    }
  };

  const upload = (file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return setError("Use a PNG, JPEG or WebP picture.");
    if (file.size > MAX_BYTES) return setError("Use a picture smaller than 512 KB.");
    void run("upload", async () => (await api.upload<{ logo_url: string }>("/chatbot/logo", file)).logo_url);
  };

  return (
    <div className="grid gap-2">
      <p className="text-sm font-semibold">Logo</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-white">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="Your current logo" className="size-full object-contain" />
          ) : (
            <ImageUp aria-hidden="true" className="theme-light size-5 text-muted" />
          )}
        </span>
        <label
          htmlFor={id}
          aria-disabled={pending !== null || undefined}
          className={buttonClass({
            size: "sm",
            variant: "secondary",
            className: "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
          })}
        >
          {pending === "upload" ? "Uploading" : url ? "Replace logo" : "Upload a logo"}
          <input
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={pending !== null}
            aria-describedby={`${id}-hint`}
            className="sr-only"
            onChange={(event) => {
              upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
        {url && (
          <Button
            size="sm"
            variant="ghost"
            loading={pending === "remove"}
            onClick={() => void run("remove", async () => (await api.delete("/chatbot/logo"), null))}
          >
            <Trash2 aria-hidden="true" /> Remove
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <p id={`${id}-hint`} className="text-sm text-muted">
        A square PNG, JPEG or WebP up to 512 KB. The logo is saved as soon as you choose it.
      </p>
    </div>
  );
}
