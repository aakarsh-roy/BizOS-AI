# API contract

Agreed before parallel work. Base path `/api`. The browser always calls same-origin `/api/...` (Next.js forwards it to the backend). Change this file first, then the code.

## Conventions
- JSON, snake_case. IDs are strings. Times are ISO 8601 UTC.
- Dashboard auth: httpOnly cookies `bz_access` (15 min) and `bz_refresh` (30 days, rotating). Send `credentials: "same-origin"`.
- Every POST/PUT/PATCH/DELETE with cookie auth must send header `X-Requested-With: bizos`.
- On 401 with code `session_expired`: call `POST /auth/refresh` once (single flight), then retry; if that fails go to `/login`.
- Errors: `{"error": {"code": "string", "message": "Plain sentence for a shop owner", "fields": {"email": "message"} | null}, "request_id": "..."}`. 422 for validation, 401, 403 (`forbidden`, `email_unverified`), 404, 409, 413, 429 (`Retry-After`), 402 `limit_reached`.
- Lists: `{"items": [], "total": 0, "page": 1, "page_size": 25}`; query `page`, `page_size` (max 100), `q`.
- Roles: `owner` > `admin` > `agent`. Agents: conversations, tickets, leads, analytics, read-only knowledge and bot. Admin: everything except billing, workspace deletion and changing the owner.

## Types
```ts
type Role = "owner" | "admin" | "agent";
User { id; name; email; role: Role | null; email_verified: boolean; is_superadmin: boolean }
Workspace { id; name; website: string|null; industry: string|null; timezone: string; plan: string; plan_features: ("resync"|"integrations"|"hide_brand")[];
  notifications: { on_lead: boolean; on_ticket: boolean; on_handoff: boolean; weekly: boolean; recipients: string[] };
  retention_days: number|null; created_at }
Setup { knowledge_added: boolean; knowledge_ready: boolean; tested: boolean; customized: boolean; installed: boolean; installed_on: string|null; dismissed: boolean }
Chatbot { public_id; name; welcome_message; tone: "friendly"|"professional"|"concise"; instructions: string;
  actions: { leads: boolean; tickets: boolean; handoff: boolean };
  appearance: { color: string /*#rrggbb*/; position: "right"|"left"; theme: "light"|"dark"|"auto"; logo_url: string|null };
  suggested_questions: string[] /*max 4*/; allowed_origins: string[];
  greeting: { enabled: boolean; delay_seconds: number; text: string };
  consent: { enabled: boolean; text: string; privacy_url: string|null };
  hours: { enabled: boolean; away_message: string; days: { [mon..sun]: {open:"09:00", close:"18:00"} | null } };
  booking_url: string|null; whatsapp_number: string|null; show_powered_by: boolean; updated_at }
Source { id; type: "file"|"website"|"answer"; title; url: string|null; status: "queued"|"processing"|"ready"|"failed"; error: string|null;
  progress: {done:number,total:number}|null; page_count: number; section_count: number; size_bytes: number|null;
  resync: "off"|"daily"|"weekly"; last_synced_at: string|null; created_at; question?: string; answer?: string }
Citation { n: number; title: string; url: string|null; excerpt: string; type: "file"|"website"|"answer" }
Message { id; role: "visitor"|"bot"|"agent"|"system"; text; author: string|null; sources: Citation[]; actions: {type:"ticket_created"|"lead_saved"|"handoff_requested"; reference: string|null}[];
  feedback: "up"|"down"|null; answered: boolean|null; created_at }
Conversation { id; title; channel: "widget"|"test"|"api"; status: "bot"|"waiting"|"human"|"closed"; visitor: {id; name: string|null; email: string|null};
  assignee: {id;name}|null; last_message: string; message_count: number; unread: boolean; page_url: string|null; created_at; updated_at }
Ticket { id; reference: "T-1001"; title; description; priority: "low"|"medium"|"high"|"urgent"; status: "open"|"in_progress"|"resolved"|"closed";
  assignee: {id;name}|null; requester: {name: string|null; email: string|null}; conversation_id: string|null; notes: Note[]; source: "chatbot"|"manual"|"form"; created_at; updated_at }
Lead { id; name; email; phone: string|null; interest: string|null; status: "new"|"contacted"|"qualified"|"won"|"lost"; assignee; conversation_id; notes: Note[]; source: "chatbot"|"manual"|"form"; created_at; updated_at }
Note { id; text; author: string; created_at }
```

## Auth `/auth`
| Call | Body | Returns |
|---|---|---|
| POST /register | name, email, password (10+ chars) | 201 `{user}` + cookies |
| POST /login | email, password | `{user}` + cookies |
| POST /refresh, POST /logout | | `{user}` / `{ok:true}` |
| GET /me | | `{user, workspace: Workspace|null}` |
| PATCH /me | name | `{user}` |
| POST /change-password | current_password, new_password | `{ok}` |
| POST /verify-email | token | `{ok}` |
| POST /resend-verification | | `{ok}` |
| POST /forgot-password | email | `{ok}` always |
| POST /reset-password | token, password | `{ok}` |
| GET /invite/{token} | | `{email, role, workspace_name, invited_by}` |
| POST /accept-invite | token, name, password | `{user}` + cookies |

Email links open the web app: `/verify-email?token=`, `/reset-password?token=`, `/invite?token=`.

## Workspace
- POST /workspace `{name, website?, industry?, timezone?}` → 201 `{workspace}` (creates the chatbot; does not import)
- GET /workspace, PATCH /workspace (name, website, industry, timezone, notifications, retention_days) → `{workspace}`
- DELETE /workspace `{confirm_name}` (owner) → `{ok}`
- GET /workspace/setup → `{setup: Setup}`; POST /workspace/setup/dismiss
- GET /team → `{members: [{id,name,email,role,joined_at}], invites: [{id,email,role,created_at,expires_at}]}`
- POST /team/invites `{email, role}` → `{invite, invite_url}`; DELETE /team/invites/{id}
- PATCH /team/members/{id} `{role}`; DELETE /team/members/{id}
- GET /audit-log?page → list of `{id, actor, action, summary, created_at}`

## Chatbot
- GET /chatbot, PUT /chatbot (any subset; nested objects may be partial) → `{chatbot, engine: {mode: "live"|"basic"}}`. `basic` means no AI key is connected and built-in answers are used: show a clear notice.
- POST /chatbot/logo (multipart `file`, PNG/JPEG/WebP up to 512 KB) → `{logo_url}`; DELETE /chatbot/logo
- GET /chatbot/install → `{snippet, last_seen_at, last_seen_url}`

## Knowledge
- GET /knowledge/sources?type&status&q → list of Source; GET /knowledge/sources/{id} → `{source, pages:[{url,title,section_count}]}`
- POST /knowledge/files (multipart `file`, PDF/DOCX/TXT up to 10 MB) → 201 `{source}`
- POST /knowledge/websites `{url, max_pages (1-20), resync}` → 201 `{source}` (scheme optional in url)
- POST /knowledge/answers `{question, answer}`; PUT /knowledge/answers/{id} → `{source}`
- PATCH /knowledge/sources/{id} `{resync?, title?}`; POST /knowledge/sources/{id}/resync; DELETE /knowledge/sources/{id}
- GET /knowledge/sources/{id}/file → original file as attachment
- GET /knowledge/gaps?status=open → list of `{id, topic, count, examples: string[], last_asked_at, status}`
- POST /knowledge/gaps/{id}/answer `{question, answer}` → `{source}`; POST /knowledge/gaps/{id}/dismiss

## Conversations (inbox)
- GET /conversations?status&channel&q&assignee(me|none|id)&from&to → list; default channel is everything except `test`. Response also has `counts: {bot, waiting, human, closed}`
- GET /conversations/{id} → `{conversation, messages, tickets: Ticket[], leads: Lead[]}`; GET /conversations/{id}/messages?after={message_id} → `{messages, status}`
- POST /conversations/{id}/takeover | handback | close | reopen → `{conversation}`; POST /conversations/{id}/reply `{text}` → `{message}` (takes over if needed)
- PATCH /conversations/{id} `{assignee_id}`; DELETE /conversations/{id} (admin)
- POST /chat/test `{message, conversation_id?}` → stream (see below)

## Tickets and leads
- GET /tickets?status&priority&assignee&q; POST; GET /{id}; PATCH /{id} (title, description, status, priority, assignee_id); DELETE /{id} (admin); POST /{id}/notes `{text}`; GET /tickets/export.csv (same filters). Single results are `{ticket}`.
- /leads mirrors this with `status` and `{lead}`; create needs name and email.

## Analytics
- GET /analytics?from=YYYY-MM-DD&to=YYYY-MM-DD → `{range, summary: {conversations, messages, resolution_rate, handoff_rate, answer_rate, leads, tickets, feedback_up, feedback_down, avg_messages}, previous: {same}, daily: [{date, conversations, leads, tickets, handoffs}], busy_hours: [{weekday 0-6 (Mon=0), hour, count}], top_questions: [{question, count}], usage: {ai_replies, limit, input_tokens, output_tokens, estimated_cost_usd}}`. Rates are 0..1 or null when there is no data. `range` also has `timezone`. `usage` always covers the current calendar month (UTC), not the chosen range.
- GET /analytics/export.csv

## Integrations, billing, privacy
- GET /webhooks → `{items:[{id,url,events,active,created_at,last_status}], event_types: string[]}`; POST `{url, events}` → `{webhook, secret}` (secret shown once); PATCH/DELETE /webhooks/{id}; POST /webhooks/{id}/test; GET /webhooks/{id}/deliveries
- GET /billing → `{enabled, provider, test_mode, plan, status, renews_at, usage:{ai_replies, limit, period_start, period_end}, plans:[{id,name,price_label,ai_replies,members,sources,features:string[]}]}`; POST /billing/checkout `{plan}` → `{url}`; POST /billing/cancel; POST /billing/webhook/{provider}
- GET /privacy/visitors?q=email → list of `{visitor_id, name, email, conversations, leads, tickets, last_seen_at}`; GET /privacy/visitors/{visitor_id}/export → JSON file; DELETE /privacy/visitors/{visitor_id}
- GET /api-keys, POST, DELETE /{id} (P2); GET /admin/workspaces (P2)

## Public
- GET /public/brand → `{name, logo_url, color, support_email, powered_by_text, powered_by_url, demo_bot_id: string|null, signup_enabled}`
- GET /public/logo/{file_id}
- GET /health/live, GET /health/ready

## Widget `/widget` (any origin, no cookies)
Snippet: `<script src="https://APP/widget.js" data-bot="PUBLIC_ID" async></script>`. API base = script origin + `/api`, override with `data-api`.

- POST /widget/session `{bot_id, resume_token?, page_url?}` → `{token, expires_in, resume_token, config, conversation: {id, status, messages: Message[]}|null}`.
  config = `{name, welcome_message, appearance, suggested_questions, greeting, consent, actions, booking_url, whatsapp_number, powered_by: {text,url}|null, away: {active, message}, handoff: boolean}`.
  403 `origin_not_allowed`, 404 `not_found`.
- All other calls: `Authorization: Bearer <token>`. On 401, request a new session with `resume_token` and retry once.
- POST /widget/chat `{message (max 2000), conversation_id?, client_id}` → stream. Repeating a `client_id` does not duplicate the visitor message (used by retry); if the answer was already finished it is replayed, not generated again.
- GET /widget/messages?conversation_id&after → `{messages, status}` (messages can repeat: ignore IDs you already have; poll every 2.5 s while status is waiting/human and the panel is open)
- POST /widget/feedback `{message_id, rating: "up"|"down"}`; POST /widget/handoff `{conversation_id?}` → `{conversation_id, status, message}` (creates the conversation when none exists yet)
- POST /widget/contact `{name, email, phone?, message, conversation_id?}` → `{reference}`
- POST /widget/reset → `{ok}` (next message starts a new conversation); DELETE /widget/me → deletes this visitor's data

## Stream format (SSE over POST)
Each event is `data: {json}\n\n`; lines starting with `:` are keep-alives.
```
{"type":"start","conversation_id":"","visitor_message_id":""}
{"type":"status","text":"Looking that up"}
{"type":"delta","text":"..."}
{"type":"sources","items":[Citation]}
{"type":"action","action":"ticket_created|lead_saved|handoff_requested","reference":"T-1001"}
{"type":"form","form":"contact","reason":"limit|away"}
{"type":"done","message_id":"","status":"bot|waiting|human","answered":true}
{"type":"error","code":"","message":"","retryable":true}
```
Text contains markdown and citation marks like `[1]` that match `sources[].n`. If status is waiting/human on send, there is no bot reply: `start` then `done`.
