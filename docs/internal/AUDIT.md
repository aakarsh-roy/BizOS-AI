# Audit of the starting point (commit aea57e0)

Method: every backend and frontend file was read, the app was installed and run against a local MongoDB 8 replica set, and used as a new customer, an attacker and a phone visitor. No model, embedding or Cloudinary keys were available, so provider-dependent paths were tested up to the provider call and read beyond it.

## Actual stack

- Backend: FastAPI, Motor, LangChain (Groq chat, Gemini embeddings), PyMuPDF, python-docx, Cloudinary, slowapi (in-memory limits).
- Frontend: Next.js 16 App Router, React 19, Tailwind 4, framer-motion, recharts. All pages are client components.
- Widget: one 827-line script that injects styles and DOM directly into the host page.
- No CI, containers, migrations, seed data, job queue, email, or structured logs.

## Data model

`users` (one `company_id` each), `companies`, `chatbots` (one per company, `public_id`), `documents`, `document_chunks` (3072-dim embedding), `conversations`, `messages`, `tickets`, `leads`. IDs across collections are strings. `messages` carried no `company_id`.

## Critical

| # | Finding | Evidence |
|---|---|---|
| C1 | **The widget cannot work on any customer website.** Global CORS allows only `FRONTEND_URL`, so the browser blocks every call from an external page. | `OPTIONS /api/chat/widget/stream` with a foreign origin returned `400 Disallowed CORS origin` |
| C2 | **SSRF in the website importer.** Any signed-up user can make the server fetch loopback, private or cloud-metadata addresses, and redirects are followed blindly. | Import of `http://127.0.0.1:8000/docs` was accepted and the server log shows `GET /docs 200` from itself |
| C3 | **Database TLS verification is switched off** (`tlsAllowInvalidCertificates=True`), which allows interception of all data. The same options stop the documented default `mongodb://localhost:27017` from connecting. | `database.py`; startup hung for 15 s and was killed |
| C4 | **Default JWT secret** `change-this-secret-key-in-production` is accepted silently in production, so tokens can be forged. | `config.py` |
| C5 | **Uploaded business files are published at public Cloudinary URLs**, under the original file name, with no access control. Same-name uploads overwrite each other. Deleting a document never deletes the file. | `documents.py` |
| C6 | Known vulnerable dependencies: python-jose 3.3.0, python-multipart, pymongo, langchain-text-splitters; npm reports 2 critical and 11 high. | `pip-audit`, `npm audit` |

## High

- H1 Widget conversations have no owner: anyone who knows a conversation ID can continue it and its history feeds the model.
- H2 24-hour tokens in `localStorage`; no refresh, logout, verification, password reset or login throttling.
- H3 Tool arguments from the model are not validated (`**tool_args`), so types, lengths and lead emails are unchecked. A malformed tool call can also raise from passing `company_id` twice.
- H4 The full tool result, including `existing_lead` name and email of *another* visitor, is streamed to the anonymous visitor.
- H5 History loads the **oldest** 20 messages, so long conversations lose recent context.
- H6 "Streaming" is simulated: the whole answer is generated, then sliced into 10-character pieces with sleeps.
- H7 No relevance handling: weak passages are given to the model without a threshold decision, and nothing marks an answer as unsupported.
- H8 Ingestion runs in `BackgroundTasks`: a restart leaves a document at "processing" for ever. No retry, no reason shown, no progress.
- H9 Rate limits are per process, per IP only, and see the proxy's IP in production. There are no usage caps, so an abuser can run up the model bill.
- H10 Invalid IDs and unescaped search text return 500 (`GET /tickets/xyz`, `GET /leads/?search=[`).
- H11 The widget loads `marked` (unpinned) and `dompurify` from a public CDN into the customer's page, plus Google Fonts, and leaks global CSS. If DOMPurify fails to load, unsanitized HTML is rendered.
- H12 PyMuPDF is AGPL-licensed, which is a legal problem for a closed-source product sold to clients.

## README claims the code does not meet

- "Streaming chat": simulated (H6).
- "Embeddable widget" and "origin restrictions": broken on external sites (C1); requests without an Origin header skip the check.
- "Source citations": a list of file names, not linked to statements, not clickable, and shown even when the answer did not use them.
- "Workspace-scoped data access on every operation": enforced by hand in each handler. `messages`, `delete_by_document` and some updates are not scoped.
- "Test suite": 4 failed, 2 errors, 2 passed. The fixtures never open a database connection.
- Thumbs up/down in the widget only change the button; the vote is thrown away.

## Medium

- Lists are unpaginated. Tickets and leads have no assignee, notes, export or lead status.
- No way to act on a visitor conversation: the inbox is mixed with the owner's own test chats.
- Tables, headers and footers in DOCX files are dropped. Encrypted or scanned PDFs finish as "completed" with 0 chunks.
- Crawler ignores robots.txt and sitemaps, has no size limit, and drops the query string.
- Free-form `print` logging; no request IDs; `/api/health` does not check the database.

## Interface

Baseline screens: `screenshots/baseline-1440.webp`, `screenshots/baseline-360.webp`.

- Dark-only dashboard next to a light landing page: two unrelated products. Three colour systems (Tailwind tokens, legacy CSS variables, hard-coded hex).
- Purple-blue gradients, glass cards, glowing shadows, emoji in headings.
- Phone: the conversation list and chat overlap, the website import button is cut off, the ticket search collapses to an icon, tone buttons overflow.
- Jargon shown to owners: "chunks", "crawl", "Conversations by Source: Chatbot / Widget".
- Failed loads are logged to the console and shown as an empty state.
- Onboarding asks for industry and description but never imports the website it asks for.
