import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("min-w-0 rounded-lg border border-line bg-surface", className)} {...props} />;
}

interface PanelProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  /** Removes the body padding, for a table or list that runs to the edges. */
  flush?: boolean;
  className?: string;
  children?: ReactNode;
}

/** A titled section of a page. */
export function Panel({ title, description, actions, footer, flush, className, children }: PanelProps) {
  return (
    <section className={cn("min-w-0 rounded-lg border border-line bg-surface", className)}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          {description && <p className="mt-0.5 max-w-prose text-sm text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children && <div className={cn(!flush && "p-4 sm:p-5")}>{children}</div>}
      {footer && <footer className="border-t border-line px-4 py-3 text-sm text-muted sm:px-5">{footer}</footer>}
    </section>
  );
}
