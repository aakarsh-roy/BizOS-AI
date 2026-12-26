import type { ReactNode } from "react";
import { Notice } from "@/components/ui/notice";

/** Shared frame for legal templates, with a review warning that cannot be missed. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <Notice tone="danger" className="my-6" title="Template: a lawyer must review this before launch">
        This text describes how the software works. It is not legal advice, and it is not final until the company running
        this site has had it checked and removed this notice.
      </Notice>
      <div className="grid gap-4 text-muted [&_h2]:mt-5 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-ink [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-1.5 [&_ul]:pl-5">
        {children}
      </div>
    </article>
  );
}

export function LegalContact({ email }: { email: string | null }) {
  if (!email) return <p>Write to us at the contact address given on our website.</p>;
  return (
    <p>
      Write to{" "}
      <a href={`mailto:${email}`} className="font-semibold text-primary-text underline underline-offset-3">
        {email}
      </a>
      .
    </p>
  );
}
