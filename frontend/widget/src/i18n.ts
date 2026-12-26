export const en = {
  open: "Open chat",
  close: "Close chat",
  dialog: "Chat with {name}",
  menu: "More options",
  assistant: "AI assistant",
  waiting: "Waiting for a person to join",
  withAgent: "You are chatting with {name}",
  closed: "This conversation is closed",
  away: "The team is away. The AI assistant can still help",
  transcript: "Conversation",
  you: "You",
  team: "Team",
  newMessages: "{n} unread messages",
  suggestions: "Suggested questions",
  placeholder: "Type your message",
  send: "Send message",
  stop: "Stop answering",
  stopped: "Stopped",
  tooLong: "{n} characters left",
  thinking: "Thinking",
  reconnecting: "Reconnecting",
  failed: "This message did not get an answer. Check your connection and try again.",
  offline: "You are offline. Check your connection.",
  tooMany: "That was a lot of messages in a short time. Wait a moment, then try again.",
  retry: "Try again",
  latest: "Go to the latest message",
  sources: "Sources",
  source: "Source {n}: {title}",
  openSource: "Open page",
  newTab: "opens in a new tab",
  helpful: "This answer was helpful",
  notHelpful: "This answer was not helpful",
  person: "Talk to a person",
  wantPerson: "I would like to talk to a person",
  handoffFailed: "We could not reach the team just now. Leave your details and they will reply.",
  book: "Book a time",
  whatsapp: "WhatsApp",
  leaveMessage: "Leave a message",
  newChat: "Start a new conversation",
  deleteData: "Delete my data",
  deleteTitle: "Delete your data?",
  deleteText: "This permanently deletes this conversation and any details you shared here. It cannot be undone.",
  deleteYes: "Delete",
  cancel: "Cancel",
  deleted: "Your data has been deleted.",
  actionFailed: "That did not work. Check your connection and try again.",
  formLimit: "The assistant is not available right now. Leave your details and the team will reply.",
  formAway: "The team is not available right now. Leave your details and they will reply.",
  name: "Name",
  email: "Email",
  phone: "Phone (optional)",
  message: "Message",
  submit: "Send",
  sending: "Sending",
  needName: "Enter your name.",
  needEmail: "Enter an email address like name@example.com.",
  needMessage: "Enter a message.",
  sent: "Thank you, {name}. The team will reply to {email}.",
  reference: "Reference: {ref}",
  agree: "Agree and continue",
  privacy: "Privacy policy",
  consentDefault: "This chat is answered by an AI assistant and your messages are stored so the team can help you.",
  consentFirst: "Please agree below to continue.",
  ticketCreated: "Request created",
  leadSaved: "Your details were passed to the team",
  handoffRequested: "The team has been asked to join",
  dismiss: "Dismiss",
  scrollable: "Scrollable content",
  previewReply: "This is a preview. Visitors will see answers from your own content here.",
};

export type Strings = typeof en;

declare global {
  interface Window {
    /** Filled by the language files (widget-hi.js). */
    BizChatText?: Record<string, Partial<Strings>>;
  }
}

export function pickLanguage(explicit?: string | null): "en" | "hi" {
  const known = [explicit, document.documentElement.lang, ...(navigator.languages ?? [navigator.language])]
    .map((l) => String(l ?? "").toLowerCase().split("-")[0])
    .find((l) => l === "en" || l === "hi");
  return known === "hi" ? "hi" : "en";
}

/**
 * English is built in. Other languages are small files next to widget.js, so
 * most visitors never download them. A file that does not load means English.
 */
export function loadStrings(lang: string, scriptUrl: string): Promise<Strings> {
  const ready = () => ({ ...en, ...window.BizChatText?.[lang] });
  if (lang === "en" || window.BizChatText?.[lang]) return Promise.resolve(ready());
  return new Promise((resolve) => {
    const script = document.createElement("script");
    const done = () => {
      script.remove();
      resolve(ready());
    };
    script.onload = script.onerror = done;
    setTimeout(done, 6000);
    script.src = new URL(`widget-${lang}.js`, scriptUrl).href;
    document.head.append(script);
  });
}

export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ""));
