"use client";

import { RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { useBrand } from "./brand";

/** Shown when a page breaks. The digest is what support needs to find it in the logs. */
export function Crash({ error, retry }: { error: unknown; retry: () => void }) {
  const { supportEmail } = useBrand();
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert" className="mx-auto max-w-lg px-4 py-20">
      <h1 className="text-2xl font-semibold tracking-tight">This page stopped working</h1>
      <p className="mt-2 text-muted">
        That&apos;s our fault, not yours. Try again, and if it keeps happening{" "}
        {supportEmail ? (
          <>
            write to{" "}
            <a href={`mailto:${supportEmail}`} className="font-semibold text-primary-text underline underline-offset-3">
              {supportEmail}
            </a>
          </>
        ) : (
          "contact support"
        )}
        .
      </p>
      {/* Not <Button>: this file loads with every page, so it stays as small as possible. */}
      <button
        type="button"
        onClick={() => retry()}
        className="mt-6 inline-flex h-10 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-semibold text-primary-ink hover:bg-primary-hover"
      >
        <RotateCcw aria-hidden="true" className="size-4" /> Try again
      </button>
      {digest && <p className="mt-4 text-xs text-subtle">Reference for support: {digest}</p>}
    </div>
  );
}
