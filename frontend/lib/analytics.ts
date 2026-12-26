import type { Analytics } from "@/types";
import { daysBetween, formatDay } from "./days";
import { formatPercent } from "./format";

const ENOUGH_TO_COMPARE = 5;

/** 0.12 means 12% more. Null for a handful of records: "200% more" for two extra leads says nothing. */
export function relativeChange(now: number, before: number): number | null {
  return before >= ENOUGH_TO_COMPARE ? (now - before) / before : null;
}

/** Shares are compared side by side. "12% more" would mean two things. */
export function previousRate(rate: number | null, period: string): string {
  return rate === null ? `No data from ${period}` : `${formatPercent(rate)} ${period}`;
}

type Daily = Analytics["daily"][number];
export interface Period extends Daily {
  /** Text for the axis and the table. */
  label: string;
}

const LONGEST_DAILY = 92;

/** One entry per day, or per week when a day would be too thin to see. */
export function byPeriod(daily: Daily[]): { unit: "day" | "week"; rows: Period[] } {
  if (daily.length <= LONGEST_DAILY) return { unit: "day", rows: daily.map((row) => ({ ...row, label: formatDay(row.date) })) };
  const rows: Period[] = [];
  for (let start = 0; start < daily.length; start += 7) {
    const week = daily.slice(start, start + 7);
    const total = (key: "conversations" | "leads" | "tickets" | "handoffs") => week.reduce((sum, row) => sum + row[key], 0);
    rows.push({
      date: week[0].date,
      label: `${formatDay(week[0].date)} to ${formatDay(week.at(-1)!.date)}`,
      conversations: total("conversations"),
      leads: total("leads"),
      tickets: total("tickets"),
      handoffs: total("handoffs"),
    });
  }
  return { unit: "week", rows };
}

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** 0 is "12 am", 13 is "1 pm". */
export function hourLabel(hour: number): string {
  return `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`;
}

/** Seven rows of 24 hours, with zeros filled in. */
export function hourGrid(busy: Analytics["busy_hours"]): { rows: number[][]; max: number; busiest: { weekday: number; hour: number; count: number } | null } {
  const rows = WEEKDAYS.map(() => Array<number>(24).fill(0));
  let busiest: { weekday: number; hour: number; count: number } | null = null;
  for (const { weekday, hour, count } of busy) {
    if (!rows[weekday] || hour < 0 || hour > 23) continue;
    rows[weekday][hour] = count;
    if (count > (busiest?.count ?? 0)) busiest = { weekday, hour, count };
  }
  return { rows, max: busiest?.count ?? 0, busiest };
}

/** Says what is wrong with a chosen range, or nothing when it is fine. The server allows one year. */
export function rangeProblem(from: string, to: string, today: string): string | undefined {
  if (!from || !to) return "Choose both dates";
  if (from > to) return "The first date must come before the second";
  if (to > today) return "The last date can't be in the future";
  if (daysBetween(from, to) > 366) return "Choose at most one year";
  return undefined;
}
