import type { Conversation, Message } from "@/types";

/**
 * Adds messages to the ones already shown. Checks for new messages overlap on
 * purpose, so the same message can arrive twice: the ID decides, and the later
 * copy wins because it may carry new feedback.
 */
export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return current;
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  // Times are parsed, not compared as text: the server leaves out ".000".
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** Notes in the chat are written to the visitor. The team reads them from the other side. */
export function noteForTeam(text: string): string {
  return text === "You asked to talk to a person" ? "The visitor asked to talk to a person" : text;
}

/** One line for the list: no source marks and no formatting signs. */
export function previewText(text: string): string {
  return noteForTeam(text)
    .replace(/\s?\[\d{1,2}\](?!\()/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/^\s*(#{1,6}|[-*])\s+/, "")
    .trim();
}

export function visitorName(conversation: Conversation): string {
  return conversation.visitor.name || conversation.visitor.email || "Visitor";
}

/** Only shows the page as a link when it is a web address. */
export function pageLabel(url: string): string {
  try {
    const { host, pathname } = new URL(url);
    return host + (pathname === "/" ? "" : pathname);
  } catch {
    return url;
  }
}
