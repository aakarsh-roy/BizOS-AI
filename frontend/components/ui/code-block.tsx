import { cn } from "@/lib/utils";
import { CopyButton } from "./copy-button";

/** Code to read or copy. Long lines scroll inside the box. */
export function CodeBlock({ label, code, className }: { label: string; code: string; className?: string }) {
  return (
    <div className={cn("min-w-0 overflow-hidden rounded-md border border-line bg-sunken", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line py-1 pr-1 pl-3">
        <p className="truncate text-sm text-muted">{label}</p>
        <CopyButton text={code} size="sm" variant="ghost" />
      </div>
      <pre tabIndex={0} aria-label={label} className="overflow-x-auto p-3 font-mono text-xs leading-5 focus-visible:-outline-offset-2">
        {code}
      </pre>
    </div>
  );
}
