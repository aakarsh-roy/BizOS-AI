import { normalizeUrl } from "./format";
import { hoursProblems } from "./hours";
import type { Chatbot } from "@/types";

/** Everything the save bar covers. The logo is a file and is saved on its own. */
export type ChatbotDraft = Omit<Chatbot, "public_id" | "updated_at">;
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const same = (a: unknown, b: unknown): boolean => {
  if (isObject(a) && isObject(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
  }
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => same(item, b[index]));
  return a === b;
};

/** The opening and closing time of a day belong together: the API refuses one without the other. */
const isDay = (value: Record<string, unknown>) => "open" in value && "close" in value;

/** Only what differs. Objects are compared inside, lists and days are sent whole. */
export function changedPart(saved: Record<string, unknown>, draft: Record<string, unknown>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [key, value] of Object.entries(draft)) {
    const before = saved[key];
    if (same(before, value)) continue;
    out[key] = isObject(value) && isObject(before) && !isDay(value) ? changedPart(before, value) : (value as Json);
  }
  return out;
}

const filled = (list: string[]) => list.map((item) => item.trim()).filter(Boolean);

const isSite = (value: string) => normalizeUrl(value) !== null || /^(https?:\/\/)?localhost(:\d+)?\/?$/i.test(value.trim());

/** Settings behind a switch. Their fields are hidden while the switch is off. */
const SWITCHED = ["greeting", "consent", "hours"] as const;

function sectionProblems(draft: ChatbotDraft, section: (typeof SWITCHED)[number]): Record<string, string> {
  if (section === "greeting") return draft.greeting.text.trim() ? {} : { "greeting.text": "Write what the bubble says" };
  if (section === "hours") {
    const problems = hoursProblems(draft.hours.days);
    if (!draft.hours.away_message.trim()) problems["hours.away_message"] = "Write what visitors see when you are closed";
    return problems;
  }
  const problems: Record<string, string> = {};
  if (!draft.consent.text.trim()) problems["consent.text"] = "Write what visitors agree to";
  if (draft.consent.privacy_url?.trim() && !isSite(draft.consent.privacy_url)) {
    problems["consent.privacy_url"] = "Enter a full web address, like https://yourshop.com/privacy";
  }
  return problems;
}

/**
 * What the server would store for this draft, so typing a space or an empty row is not a change.
 * A switched-off setting with a mistake inside keeps its saved text: nobody can see the mistake to fix it.
 */
export function cleanDraft(draft: ChatbotDraft, saved: ChatbotDraft): ChatbotDraft {
  const keep = (section: (typeof SWITCHED)[number]) =>
    !draft[section].enabled && Object.keys(sectionProblems(draft, section)).length > 0;
  return {
    ...draft,
    name: draft.name.trim(),
    welcome_message: draft.welcome_message.trim(),
    instructions: draft.instructions.trim(),
    suggested_questions: filled(draft.suggested_questions),
    allowed_origins: filled(draft.allowed_origins),
    greeting: keep("greeting")
      ? { ...saved.greeting, enabled: false }
      : { ...draft.greeting, text: draft.greeting.text.trim() },
    consent: keep("consent")
      ? { ...saved.consent, enabled: false }
      : { ...draft.consent, text: draft.consent.text.trim(), privacy_url: draft.consent.privacy_url?.trim() || null },
    hours: keep("hours")
      ? { ...saved.hours, enabled: false }
      : { ...draft.hours, away_message: draft.hours.away_message.trim() },
    booking_url: draft.booking_url?.trim() || null,
    whatsapp_number: draft.whatsapp_number?.trim() || null,
  };
}

/** Checks before saving. Keys match the field names in API errors. */
export function draftProblems(draft: ChatbotDraft): Record<string, string> {
  const problems: Record<string, string> = {};
  if (!draft.name.trim()) problems.name = "Give your chatbot a name";
  if (!draft.welcome_message.trim()) problems.welcome_message = "Write a short welcome";
  for (const section of SWITCHED) if (draft[section].enabled) Object.assign(problems, sectionProblems(draft, section));
  if (draft.booking_url?.trim() && !isSite(draft.booking_url)) {
    problems.booking_url = "Enter a full web address, like https://cal.com/yourshop";
  }
  draft.allowed_origins.forEach((origin, index) => {
    if (origin.trim() && !isSite(origin)) problems[`allowed_origins.${index}`] = "Enter a web address like yourshop.com";
  });
  return problems;
}
