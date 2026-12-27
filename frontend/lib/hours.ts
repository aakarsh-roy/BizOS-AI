import type { Chatbot, Weekday } from "@/types";

export type DayHours = { open: string; close: string } | null;
export type Days = Chatbot["hours"]["days"];

export const WEEKDAYS: { id: Weekday; name: string }[] = [
  { id: "mon", name: "Monday" },
  { id: "tue", name: "Tuesday" },
  { id: "wed", name: "Wednesday" },
  { id: "thu", name: "Thursday" },
  { id: "fri", name: "Friday" },
  { id: "sat", name: "Saturday" },
  { id: "sun", name: "Sunday" },
];

export const DEFAULT_DAY = { open: "09:00", close: "18:00" };

/** "09:30" becomes "9:30 am". The end of the day is written 24:00. */
export function timeLabel(time: string): string {
  if (time === "24:00") return "Midnight";
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

/** Half-hour steps, plus a saved time that falls between them. */
export function timeOptions(kind: "open" | "close", current: string, opens?: string): { value: string; label: string }[] {
  const times = Array.from({ length: 49 }, (_, step) => {
    const hour = String(Math.floor(step / 2)).padStart(2, "0");
    return `${hour}:${step % 2 ? "30" : "00"}`;
  }).filter((time) => (kind === "open" ? time !== "24:00" : time !== "00:00"));
  if (!times.includes(current)) times.push(current);
  times.sort();
  if (!opens) return times.map((value) => ({ value, label: timeLabel(value) }));
  // Closing times after midnight belong to the next day and come last.
  const later = times.filter((time) => time > opens);
  const nextDay = times.filter((time) => time < opens);
  return [
    ...later.map((value) => ({ value, label: timeLabel(value) })),
    ...nextDay.map((value) => ({ value, label: timeLabel(value) })),
    ...(current === opens ? [{ value: current, label: timeLabel(current) }] : []),
  ];
}

/** An earlier closing time means after midnight, so only equal times are a mistake. */
export function dayProblem(day: DayHours): string | undefined {
  return day && day.open === day.close ? "Opening and closing time cannot be the same." : undefined;
}

/** Problems by field name, in the same form the API uses. */
export function hoursProblems(days: Days): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const { id } of WEEKDAYS) {
    const problem = dayProblem(days[id]);
    if (problem) problems[`hours.days.${id}`] = problem;
  }
  return problems;
}

/** Gives every open day the hours of one day. Closed days stay closed. */
export function copyToOpenDays(days: Days, from: Weekday): Days {
  const source = days[from];
  if (!source) return days;
  const next = { ...days };
  for (const { id } of WEEKDAYS) if (next[id]) next[id] = { ...source };
  return next;
}
