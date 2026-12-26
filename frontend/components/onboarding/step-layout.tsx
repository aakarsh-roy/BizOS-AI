import type { ReactNode } from "react";

/** Same heading and button row on every step. */
export function StepLayout({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1.5 max-w-prose text-muted">{description}</p>
      <div className="mt-6 grid gap-5">{children}</div>
      <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-line pt-5">{actions}</div>
    </>
  );
}
