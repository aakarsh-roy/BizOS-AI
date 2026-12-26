export type Rating = "up" | "down";
export type ConversationStatus = "bot" | "waiting" | "human" | "closed";
export type Role = "visitor" | "bot" | "agent" | "system";
export type ActionType = "ticket_created" | "lead_saved" | "handoff_requested";
export type FormReason = "limit" | "away" | "request";

export interface Citation {
  n: number;
  title: string;
  url: string | null;
  excerpt: string;
  type: "file" | "website" | "answer";
}

export interface MessageAction {
  type: ActionType;
  reference: string | null;
}

export interface ServerMessage {
  id: string;
  role: Role;
  text: string;
  author: string | null;
  sources: Citation[];
  actions: MessageAction[];
  feedback: Rating | null;
  answered: boolean | null;
  created_at: string;
}

export interface WidgetConfig {
  name: string;
  welcome_message: string;
  appearance: {
    color: string;
    position: "right" | "left";
    theme: "light" | "dark" | "auto";
    logo_url: string | null;
  };
  suggested_questions: string[];
  greeting: { enabled: boolean; delay_seconds: number; text: string };
  consent: { enabled: boolean; text: string; privacy_url: string | null };
  actions: { leads: boolean; tickets: boolean; handoff: boolean };
  booking_url: string | null;
  whatsapp_number: string | null;
  powered_by: { text: string; url: string } | null;
  away: { active: boolean; message: string };
  handoff: boolean;
}

/** What callers may pass to preview(): any part of the config. */
export type PartialConfig = {
  [K in keyof WidgetConfig]?: WidgetConfig[K] extends unknown[] | string | boolean | null
    ? WidgetConfig[K]
    : Partial<NonNullable<WidgetConfig[K]>> | null;
};

export interface SessionResponse {
  token: string;
  expires_in: number;
  resume_token: string;
  config: PartialConfig;
  conversation: { id: string; status: ConversationStatus; messages: ServerMessage[] } | null;
}

export type StreamEvent =
  | { type: "start"; conversation_id: string; visitor_message_id: string }
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "sources"; items: Citation[] }
  | { type: "action"; action: ActionType; reference: string | null }
  | { type: "form"; form: "contact"; reason: "limit" | "away" }
  | { type: "done"; message_id: string; status: ConversationStatus; answered: boolean }
  | { type: "error"; code: string; message: string; retryable: boolean };

export interface ContactDetails {
  name: string;
  email: string;
  phone?: string;
  message: string;
}
