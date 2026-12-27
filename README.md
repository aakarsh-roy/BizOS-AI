# BizOS AI

An AI chatbot for small and mid-size businesses. The owner enters a web address, the chatbot reads the site and answers visitors with sources, takes leads and problems, and calls a person when one is needed. One line of code puts it on any website.

![Inbox with a live handoff](docs/screenshots/inbox.webp)

| Visitor on a phone | Setting it up | What it could not answer |
|---|---|---|
| ![Chat on a phone](docs/screenshots/widget-phone.webp) | ![Chatbot settings with live preview](docs/screenshots/chatbot.webp) | ![Unanswered questions](docs/screenshots/gaps.webp) |

## What it does

- **One chatbot per business**, grounded in its website, PDF, Word and text files, and written answers. Every answer names its source. When the content has no answer, it says so.
- **Checked before it is shown:** prices, times, phone numbers, emails and links that are not in the business's content are held back by the server.
- **English, Hindi and Hinglish** questions against English content.
- **Live handoff:** the visitor asks for a person, the team is alerted and replies in the same chat, then hands back.
- **Inbox, leads and tickets** with status, assignee, notes, search and export.
- **Unanswered questions**, grouped, with one-click "Add an answer".
- **Analytics** the owner understands: solved by the chatbot, busy hours, top questions.
- **Team** with owner, admin and agent roles, activity log, email notifications, a weekly summary, signed webhooks, a small REST API.
- **White label:** name, logo, colours, domain and "powered by" text by configuration.
- **Privacy:** consent, export and deletion per visitor, automatic deletion after a chosen time.
- **Billing** through Stripe or Razorpay, or switched off for a single client.

Not included: two-factor sign-in, a WhatsApp bot (the chat can show a WhatsApp link), a translated dashboard, several chatbots per business (by design).

## Quick start

You need Docker with the compose plugin.

```bash
git clone https://github.com/aakarsh-roy/BizOS-AI.git && cd BizOS-AI
```
```bash
./scripts/init-env.sh && docker compose up -d --build
```
```bash
docker compose exec api python -m app.demo.seed --password demo-password-1
```

| Open | |
|---|---|
| http://localhost:3000/login | Dashboard. Sign in with `demo@example.com` and the password you chose |
| http://localhost:3000/demo-store | The example shop with the live chat |
| http://localhost:3000 | Public website |

It works without any key: the chat then quotes the best matching passage instead of writing replies. For real answers, put a [Groq](https://console.groq.com) key or any OpenAI-compatible service in `.env` as `LLM_API_KEY` and run `docker compose up -d` again.

## Documents

| For | Read |
|---|---|
| Putting it on a server | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Setting up and branding a client | [docs/CLIENT_ONBOARDING.md](docs/CLIENT_ONBOARDING.md) |
| The client's staff | [docs/USER_GUIDE.md](docs/USER_GUIDE.md) |
| A client's technical contact | [docs/SECURITY.md](docs/SECURITY.md) |
| Selling it | [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) |
| Limits under load | [docs/LOAD_TEST.md](docs/LOAD_TEST.md) |
| Answer quality | [backend/evals/README.md](backend/evals/README.md) |

## How it is built

```
visitor's website ── widget.js ─┐
                                ├─► web (Next.js) ──► api (FastAPI) ──► MongoDB
owner's browser ── dashboard ───┘                       │  background jobs
                                                        ├─► chat model (any OpenAI-compatible API)
                                                        └─► search model (local, or Gemini)
```

One question: rewrite a follow-up into a full question → search by meaning and by words → keep relevant passages → the model answers with numbered sources, or asks for one of four allowed actions → the server checks each action and each sentence → stream to the visitor.

| Folder | |
|---|---|
| `backend/app/db` | The only code that touches the database. Adds the workspace to every query |
| `backend/app/ai` | Model provider, prompts, tools, fact guard, answer engine |
| `backend/app/knowledge` | Importing, passages, search |
| `backend/app/api`, `services`, `jobs` | Routes, business rules, background work |
| `backend/evals` | 77 answer-quality cases and the runner |
| `frontend/app`, `components` | Public site and dashboard |
| `frontend/widget` | The embeddable chat, under 20 KB compressed |
| `e2e` | Browser tests across the whole product |

## Configuration

Everything is an environment variable, explained in [.env.example](.env.example). The app checks them at startup and says in plain words what is wrong.

## Development

Needs Python 3.12+, Node 22+ and MongoDB on `localhost:27017`.

```bash
make setup
```
```bash
make seed && make dev
```

`make check` runs lint and types, `make test` the unit and integration tests, `make e2e` the browser tests (build the frontend first: `cd frontend && npm run build`), `make eval` the answer-quality suite. CI runs all but the eval on every push, plus a container start, dependency audits and a secret scan.

Changing prompts, search or the model? Run the eval before and after. Adding a route? Add it to `backend/tests/test_isolation.py`, or the build fails.
