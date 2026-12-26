import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface StatProps {
  label: string;
  value: ReactNode;
  /** Relative change to the previous period, 0.12 for +12%. Null when there is nothing to compare. */
  change?: number | null;
  /** Set when a rise is bad news, such as handoffs. */
  lowerIsBetter?: boolean;
  hint?: ReactNode;
}

export function Stat({ label, value, change, lowerIsBetter, hint }: StatProps) {
  const rounded = change === undefined || change === null ? null : Math.round(change * 100);
  const Arrow = rounded === null || rounded === 0 ? ArrowRight : rounded > 0 ? ArrowUpRight : ArrowDownRight;
  const good = rounded !== null && rounded !== 0 && rounded > 0 !== Boolean(lowerIsBetter);
  return (
    <div className="min-w-0 px-4 py-4 sm:px-5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1">
        <span className="block font-display text-2xl font-semibold tracking-tight">{value}</span>
        {rounded !== null && (
          <span
            className={cn(
              "tnum mt-1 flex items-start gap-1 text-sm",
              rounded === 0 ? "text-muted" : good ? "text-success" : "text-danger",
            )}
          >
            <Arrow aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {rounded === 0 ? "No change" : `${Math.abs(rounded)}% ${rounded > 0 ? "more" : "less"} than before`}
          </span>
        )}
        {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
      </dd>
    </div>
  );
}

/** Stats share one box with dividing lines instead of floating in separate cards. */
export function StatGroup({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <dl
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4 [&>div]:bg-surface",
        className,
      )}
    >
      {children}
    </dl>
  );
}
