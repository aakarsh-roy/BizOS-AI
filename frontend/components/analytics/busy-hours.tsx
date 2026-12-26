import { hourGrid, hourLabel, WEEKDAYS } from "@/lib/analytics";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Analytics } from "@/types";

/** Steps instead of a smooth scale, so neighbours can be told apart and numbers stay readable. */
const STEPS = [0, 18, 36, 78, 100];

const stepOf = (count: number, max: number) => (count === 0 ? 0 : Math.max(1, Math.ceil((count / max) * 4)));
const fill = (step: number) => `color-mix(in oklab, var(--chart-1) ${STEPS[step]}%, var(--sunken))`;

/** When visitors write: one row per weekday, one column per hour. A real table, so it also reads aloud. */
export function BusyHours({ busy, timezone }: { busy: Analytics["busy_hours"]; timezone: string }) {
  const { rows, max, busiest } = hourGrid(busy);
  return (
    <div>
      {busiest && (
        <p className="mb-4 text-sm">
          Most conversations start on <strong className="font-semibold">{WEEKDAYS[busiest.weekday]} between {hourLabel(busiest.hour)} and {hourLabel((busiest.hour + 1) % 24)}</strong>.
        </p>
      )}
      <table className="w-full table-fixed border-separate border-spacing-0.5 text-xs">
        <caption className="sr-only">Conversations started, by weekday and hour</caption>
        <thead>
          <tr>
            <td className="w-9 sm:w-24" />
            {rows[0].map((_, hour) => (
              <th key={hour} scope="col" className="relative h-5 p-0 text-left font-normal text-muted">
                <span className="sr-only">{hourLabel(hour)}</span>
                {hour % 6 === 0 && (
                  <span aria-hidden="true" className="absolute top-0 left-0 whitespace-nowrap">
                    {hourLabel(hour)}
                  </span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((counts, weekday) => (
            <tr key={weekday}>
              <th scope="row" className="pr-2 text-left font-normal text-muted">
                <span className="max-sm:hidden">{WEEKDAYS[weekday]}</span>
                <span aria-hidden="true" className="sm:hidden">
                  {WEEKDAYS[weekday].slice(0, 3)}
                </span>
                <span className="sr-only sm:hidden">{WEEKDAYS[weekday]}</span>
              </th>
              {counts.map((count, hour) => {
                const step = stepOf(count, max);
                return (
                  <td
                    key={hour}
                    title={`${WEEKDAYS[weekday]}, ${hourLabel(hour)}: ${plural(count, "conversation")}`}
                    className="h-7 rounded-xs p-0 text-center hover:outline-2 hover:outline-ink"
                    style={{ background: fill(step) }}
                  >
                    <span className={cn("max-lg:sr-only", count === 0 && "sr-only", step > 2 ? "text-surface" : "text-ink")}>{count}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted">
        <p>Times in {timezone.replaceAll("_", " ")}</p>
        <p aria-hidden="true" className="flex items-center gap-1">
          Fewer
          {STEPS.map((_, step) => (
            <span key={step} className="size-3.5 rounded-xs" style={{ background: fill(step) }} />
          ))}
          More
        </p>
      </div>
    </div>
  );
}
