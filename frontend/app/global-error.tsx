"use client";

import "./globals.css";

/** Last resort: the layout itself failed, so nothing from it can be used here. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong</title>
        <main className="mx-auto max-w-lg px-4 py-20">
          <h1 className="text-2xl font-semibold tracking-tight">This site stopped working</h1>
          <p className="mt-2 text-muted">That&apos;s our fault, not yours. Please try again in a moment.</p>
          <button type="button" onClick={() => retry()} className="mt-6 h-10 rounded-md bg-ink px-4 text-sm font-semibold text-canvas">
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
