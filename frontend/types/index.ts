/** Types from docs/internal/API_CONTRACT.md. Change the contract first, then this file. */

export type Role = "owner" | "admin" | "agent";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  email_verified: boolean;
  is_superadmin: boolean;
}

export type PlanFeature = "resync" | "integrations" | "hide_brand";

export interface Workspace {
  id: string;
  name: string;
  website: string | null;
  industry: string | null;
  timezone: string;
  plan: string;
  plan_features: PlanFeature[];
  is_demo?: boolean;
  notifications: { on_lead: boolean; on_ticket: boolean; on_handoff: boolean; weekly: boolean; recipients: string[] };
  retention_days: number | null;
  created_at: string;
}

export interface Session {
  user: User;
  workspace: Workspace | null;
}

export interface Setup {
  knowledge_added: boolean;
  knowledge_ready: boolean;
  tested: boolean;
  customized: boolean;
  installed: boolean;
  installed_on: string | null;
  dismissed: boolean;
}

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type Tone = "friendly" | "professional" | "concise";

export interface Chatbot {
  public_id: string;
  name: string;
  welcome_message: string;
  tone: Tone;
  instructions: string;
  actions: { leads: boolean; tickets: boolean; handoff: boolean };
  appearance: {
    color: string;
    position: "right" | "left";
    theme: "light" | "dark" | "auto";
    logo_url: string | null;
  };
  suggested_questions: string[];
  allowed_origins: string[];
  greeting: { enabled: boolean; delay_seconds: number; text: string };
  consent: { enabled: boolean; text: string; privacy_url: string | null };
  hours: {
    enabled: boolean;
    away_message: string;
    days: Record<Weekday, { open: string; close: string } | null>;
  };
  booking_url: string | null;
  whatsapp_number: string | null;
  show_powered_by: boolean;
  updated_at: string;
}

/** `basic` means no AI key is connected and built-in answers are used. */
export interface ChatbotResponse {
  chatbot: Chatbot;
  engine: { mode: "live" | "basic" };
}

export interface InstallInfo {
  snippet: string;
  last_seen_at: string | null;
  last_seen_url: string | null;
}

export type SourceType = "file" | "website" | "answer";
export type SourceStatus = "queued" | "processing" | "ready" | "failed";
export type Resync = "off" | "daily" | "weekly";

export interface Source {
  id: string;
  type: SourceType;
  title: string;
  url: string | null;
  status: SourceStatus;
  error: string | null;
  progress: { done: number; total: number } | null;
  page_count: number;
  section_count: number;
  size_bytes: number | null;
  resync: Resync;
  last_synced_at: string | null;
  created_at: string;
  question?: string;
  answer?: string;
}

export interface SourceDetail {
  source: Source;
  pages: { url: string; title: string; section_count: number }[];
}

export interface KnowledgeGap {
  id: string;
  topic: string;
  count: number;
  examples: string[];
  last_asked_at: string;
  status: string;
}

export interface Citation {
  n: number;
  title: string;
  url: string | null;
  excerpt: string;
  type: SourceType;
}

export type ChatActionType = "ticket_created" | "lead_saved" | "handoff_requested";

export interface ChatAction {
  type: ChatActionType;
  reference: string | null;
}

export interface Message {
  id: string;
  role: "visitor" | "bot" | "agent" | "system";
  text: string;
  author: string | null;
  sources: Citation[];
  actions: ChatAction[];
  feedback: "up" | "down" | null;
  answered: boolean | null;
  created_at: string;
}

export interface Person {
  id: string;
  name: string;
}

export type ConversationStatus = "bot" | "waiting" | "human" | "closed";

export interface Conversation {
  id: string;
  title: string;
  channel: "widget" | "test" | "api";
  status: ConversationStatus;
  visitor: { id: string; name: string | null; email: string | null };
  assignee: Person | null;
  last_message: string;
  message_count: number;
  unread: boolean;
  page_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  text: string;
  author: string;
  created_at: string;
}

export type TicketPriority = "low" | "medium" | "high" | "urgent";
export type TicketStatus = "open" | "in_progress" | "resolved" | "closed";
export type RecordSource = "chatbot" | "manual" | "form";

export interface Ticket {
  id: string;
  reference: string;
  title: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  assignee: Person | null;
  requester: { name: string | null; email: string | null };
  conversation_id: string | null;
  notes: Note[];
  source: RecordSource;
  created_at: string;
  updated_at: string;
}

export type LeadStatus = "new" | "contacted" | "qualified" | "won" | "lost";

export interface Lead {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  interest: string | null;
  status: LeadStatus;
  assignee: Person | null;
  conversation_id: string | null;
  notes: Note[];
  source: RecordSource;
  created_at: string;
  updated_at: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface ConversationList extends Paginated<Conversation> {
  counts: Record<ConversationStatus, number>;
}

export interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
  tickets: Ticket[];
  leads: Lead[];
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  joined_at: string;
}

export interface TeamInvite {
  id: string;
  email: string;
  role: Role;
  created_at: string;
  expires_at: string;
}

export interface Team {
  members: TeamMember[];
  invites: TeamInvite[];
}

export interface InviteInfo {
  email: string;
  role: Role;
  workspace_name: string;
  invited_by: string;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  summary: string;
  created_at: string;
}

export interface AnalyticsSummary {
  conversations: number;
  messages: number;
  resolution_rate: number | null;
  handoff_rate: number | null;
  answer_rate: number | null;
  leads: number;
  tickets: number;
  feedback_up: number;
  feedback_down: number;
  avg_messages: number | null;
}

export interface Analytics {
  range: { from: string; to: string; timezone: string };
  summary: AnalyticsSummary;
  previous: AnalyticsSummary;
  daily: { date: string; conversations: number; leads: number; tickets: number; handoffs: number }[];
  busy_hours: { weekday: number; hour: number; count: number }[];
  top_questions: { question: string; count: number }[];
  usage: {
    ai_replies: number;
    limit: number | null;
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: number | null;
  };
}

export interface Webhook {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  created_at: string;
  /** How the most recent delivery ended. Null before the first one. */
  last_status: "delivered" | "failed" | null;
}

export interface WebhookList {
  items: Webhook[];
  event_types: string[];
}

export interface WebhookDelivery {
  id: string;
  event: string;
  status: "queued" | "delivered" | "failed" | "cancelled";
  attempts: number;
  response_status: number | null;
  error: string | null;
  created_at: string;
}

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

export interface BillingPlan {
  id: string;
  name: string;
  price_label: string;
  ai_replies: number;
  members: number;
  sources: number;
  features: string[];
}

export interface Billing {
  enabled: boolean;
  provider: string | null;
  test_mode: boolean;
  plan: string;
  status: string;
  cancel_at_period_end: boolean;
  renews_at: string | null;
  usage: { ai_replies: number; limit: number | null; period_start: string; period_end: string };
  plans: BillingPlan[];
}

export interface PrivacyVisitor {
  visitor_id: string;
  name: string | null;
  email: string | null;
  conversations: number;
  leads: number;
  tickets: number;
  last_seen_at: string;
}

/** One client in the operator panel. */
export interface AdminWorkspace {
  id: string;
  name: string;
  website: string | null;
  plan: string;
  plan_features: PlanFeature[];
  is_demo: boolean;
  created_at: string;
  owner: { name: string; email: string } | null;
  ai_replies: number;
  estimated_cost_usd: number;
  conversations: number;
  last_seen_at: string | null;
}

export interface AdminWorkspaceList extends Paginated<AdminWorkspace> {
  plans: { id: string; name: string }[];
}

export interface PublicBrand {
  name: string;
  logo_url: string | null;
  color: string;
  support_email: string | null;
  powered_by_text: string | null;
  powered_by_url: string | null;
  demo_bot_id: string | null;
  signup_enabled: boolean;
}

/** Events sent while the chatbot answers. */
export type StreamEvent =
  | { type: "start"; conversation_id: string; visitor_message_id: string }
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "sources"; items: Citation[] }
  | { type: "action"; action: ChatActionType; reference: string | null }
  | { type: "form"; form: "contact"; reason: "limit" | "away" }
  | { type: "done"; message_id: string; status: ConversationStatus; answered: boolean | null }
  | { type: "error"; code: string; message: string; retryable: boolean };
