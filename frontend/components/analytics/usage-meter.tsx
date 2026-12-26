import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Analytics } from "@/types";

/** AI replies this calendar month against the plan. The count always covers the month, not a chosen date range. */
export function UsageMeter({ usage }: { usage: Analytics["usage"] }) {
  const { ai_replies: used, limit } = usage;
  const share = limit ? Math.min(1, used / limit) : 0;
  // Months are counted in UTC.
  const month = new Date().toLocaleDateString(undefined, { month: "long", timeZone: "UTC" });
  const full = limit !== null && used >= limit;
  const close = !full && share >= 0.8;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <p className="font-semibold">AI replies in {month}</p>
        <p className="tnum text-muted">{limit ? `${formatNumber(used)} of ${formatNumber(limit)}` : `${formatNumber(used)}, no limit`}</p>
      </div>
      {limit !== null && (
        <div
          role="meter"
          aria-label={`AI replies used in ${month}`}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          aria-valuetext={`${formatNumber(used)} of ${formatNumber(limit)}`}
          className="mt-2 h-2 overflow-hidden rounded-xs bg-sunken"
        >
          <div className={cn("h-full rounded-xs", full || close ? "bg-danger-fill" : "bg-chart-1")} style={{ width: `${share * 100}%` }} />
        </div>
      )}
      {full && <p className="mt-2 text-sm text-danger">The limit is reached. Visitors get the contact form instead of an answer until next month.</p>}
      {close && <p className="mt-2 text-sm text-danger">You have used most of this month&apos;s replies. After that, visitors get the contact form.</p>}
    </div>
  );
}
