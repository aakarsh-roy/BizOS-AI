# Plan

Source of truth for scope. Order: broken things, security, core quality, UI, P1, P2. Status lives in PROGRESS.md.

## Decisions

| Decision | Reason |
|---|---|
| Keep FastAPI, MongoDB, Next.js, Tailwind | They fit the product. No rewrite for taste. |
| Motor to PyMongo Async | Motor is deprecated; the PyMongo release that fixes the advisories includes the async client. |
| python-jose/passlib to PyJWT/bcrypt | Known vulnerabilities, unmaintained. |
| LangChain to a small provider module over HTTP | Needs timeouts, retries, fallback model, token accounting and real streaming in one place; removes vulnerable packages. |
| PyMuPDF to pypdfium2 | AGPL is not compatible with closed-source client installs. |
| Cloudinary to private storage in MongoDB GridFS | Files must not be public; one less account for each client. |
| Vector search: `atlas` or built-in `exact` mode | Atlas Vector Search needs Atlas. Exact cosine search inside one workspace is accurate and fast up to about 20,000 passages, and lets a client run on any MongoDB. |
| Browser talks to one domain; Next.js forwards `/api` | httpOnly cookies work without third-party cookie problems, and the snippet is one line. |
| Job queue in MongoDB | Survives restarts, retries, no extra service to run. |
| Live handoff by short polling (2.5 s) | Works on every host and with several instances. |
| Merge reviewed branches with git instead of pull requests | The available GitHub integration adds an attribution footer to pull requests, which the brief forbids. |
| `master` is the release branch | It is the repository's existing default branch. "main" in the brief is read as `master`. |

## Backlog and acceptance criteria

### P0
1. **Platform**: central tenant data layer, config validation at startup, JSON logs with request IDs, error format, health/readiness, graceful shutdown. *Done when* a static test fails the build if a handler touches the database outside the tenant layer.
2. **Sessions**: 15-minute access and rotating refresh cookies, reuse detection, verification, reset, throttling. *Done when* tests cover rotation, reuse, expiry, throttling.
3. **Isolation tests**: *done when* every registered route is in the isolation matrix and a new route without an entry fails the test.
4. **Knowledge**: queue, retries, reasons, progress, re-sync, clean delete, SSRF-safe crawler. *Done when* tests cover redirects and DNS answers to private IPs, retry, and vector deletion.
5. **Answers**: hybrid retrieval, threshold, rewrite, numbered citations, server-side fact guard, language match, validated tools. *Done when* the eval meets section 7 or is ready to run.
6. **Widget**: shadow DOM, under 20 KB gzipped, signed sessions, resume, stop/retry, full-screen phone. *Done when* E2E passes on plain HTML, React and hostile CSS.
7. **Design system and every screen**, light and dark, 360/768/1440. *Done when* axe reports no serious issue and screenshots have been reviewed.
8. **Onboarding** under five minutes. **Inbox, tickets, leads** with search, filters, notes, assignee, export.

### P1
9. Handoff, team and roles, audit log, email, webhooks, knowledge gaps, feedback, business analytics, Q&A, scheduled re-sync, billing adapter, white label, privacy.

### P2 (after P0 and P1)
10. Business hours, greeting rules, booking link, WhatsApp link, API keys, super-admin, localization.

### Release
11. CI, containers, seed, evals, load test, Lighthouse, handover documents, tag.
