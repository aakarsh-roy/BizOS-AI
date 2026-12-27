"use client";

import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Select } from "@/components/ui/input";
import { copyToOpenDays, DEFAULT_DAY, timeLabel, timeOptions, WEEKDAYS, type Days } from "@/lib/hours";

interface HoursEditorProps {
  days: Days;
  onChange: (days: Days) => void;
  errors: Record<string, string>;
}

/** Opening hours, one line for each day. */
export function HoursEditor({ days, onChange, errors }: HoursEditorProps) {
  const firstOpen = WEEKDAYS.find(({ id }) => days[id]);
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-semibold">Opening hours</legend>
      <ul className="mt-2 rounded-md border border-line">
        {WEEKDAYS.map(({ id, name }) => {
          const day = days[id];
          const error = errors[`hours.days.${id}`];
          return (
            <li key={id} className="border-b border-line px-3 py-2 last:border-0">
              <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
                <Checkbox
                  label={name}
                  checked={day !== null}
                  onChange={(event) => onChange({ ...days, [id]: event.target.checked ? { ...DEFAULT_DAY } : null })}
                  className="w-32"
                />
                {day ? (
                  <div className="flex min-w-0 items-center gap-1.5 text-sm max-sm:w-full max-sm:pb-1 sm:flex-1">
                    <Select
                      aria-label={`${name}: opens at`}
                      options={timeOptions("open", day.open)}
                      value={day.open}
                      onChange={(event) => onChange({ ...days, [id]: { ...day, open: event.target.value } })}
                      className="min-w-0 flex-1 max-sm:[&_select]:pr-7 max-sm:[&_select]:pl-2.5 sm:max-w-36"
                    />
                    <span className="text-muted">to</span>
                    <Select
                      aria-label={`${name}: closes at`}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `hours-${id}-error` : undefined}
                      options={timeOptions("close", day.close, day.open)}
                      value={day.close}
                      onChange={(event) => onChange({ ...days, [id]: { ...day, close: event.target.value } })}
                      className="min-w-0 flex-1 max-sm:[&_select]:pr-7 max-sm:[&_select]:pl-2.5 sm:max-w-36"
                    />
                  </div>
                ) : (
                  <span className="text-sm text-muted">Closed</span>
                )}
              </div>
              {day && day.close < day.open && (
                <p className="mb-1 text-sm text-muted sm:pl-[8.75rem]">Open past midnight, until {timeLabel(day.close)} the next day.</p>
              )}
              {error && (
                <p id={`hours-${id}-error`} className="mt-1 text-sm text-danger">
                  {error}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {firstOpen && (
        <Button size="sm" variant="ghost" onClick={() => onChange(copyToOpenDays(days, firstOpen.id))} className="mt-2">
          <Copy aria-hidden="true" /> Use {firstOpen.name}&apos;s hours for every open day
        </Button>
      )}
    </fieldset>
  );
}
