# Deployment

One installation runs on one server with Docker. It holds the database, the app, background work and the search model, so there is nothing else to sign up for except an AI key.

## What you need

| | Minimum | Comfortable |
|---|---|---|
| Server | 2 vCPU, 4 GB memory, 30 GB disk, Ubuntu 24.04 | 4 vCPU, 8 GB |
| Software | Docker 24+ with the compose plugin | |
| Domain | One name, for example `chat.client.com`, pointing to the server (A record) | |
| AI key | A [Groq](https://console.groq.com) key, or any service with an OpenAI-compatible chat API | |
| Email | SMTP details from any provider | |

## Install

```bash
git clone https://github.com/aakarsh-roy/BizOS-AI.git bizos && cd bizos
```
```bash
./scripts/init-env.sh
```

Open `.env` and set at least:

| Setting | Example |
|---|---|
| `FRONTEND_URL` | `https://chat.client.com` |
| `DOMAIN` | `chat.client.com` |
| `BRAND_NAME`, `BRAND_COLOR`, `BRAND_SUPPORT_EMAIL` | the client's |
| `LLM_API_KEY` | your key |
| `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM` | your mail provider |
| `SUPERADMIN_EMAILS` | your own address |

Every setting is explained in `.env.example`. Open ports 80 and 443 in the firewall, then:

```bash
docker compose --profile https up -d --build
```

Create your own operator account (the address in `SUPERADMIN_EMAILS`) at `/register` right away and confirm it, before telling anyone the address.

The HTTPS certificate is requested on the first visit. Check that all is well:

```bash
curl https://chat.client.com/api/health/ready
```

The answer is `{"status":"ok"}`. If a container keeps restarting, `docker compose logs api` says which setting is wrong in plain words.

**Without HTTPS on your own computer:** leave the addresses as they are and run `docker compose up -d --build`, then open http://localhost:3000.

**Behind your own proxy (nginx, Traefik):** leave out `--profile https`, forward the domain to port 3000, set `X-Forwarded-For` to the visitor's address (replace it, do not append what the visitor sent), and turn off response buffering for `/api/`. Never open port 3000 to the internet directly: visitors could then forge their address and avoid the limits.

## Demo workspace

```bash
docker compose exec api python -m app.demo.seed --password choose-a-password
```

It creates a fictional bike shop with a website at `/demo-store`, 30 days of sample chats answered by the built-in engine, leads and tickets. The public landing page shows it as the live demo. `--reset` rebuilds only this workspace. Do not seed a client's own installation unless you want the demo there.

## Database indexes

All indexes and data migrations are created when the api container starts. Migrations only add fields, so the previous version can still read the data. Nothing to do by hand, except for Atlas Vector Search.

**Large knowledge (more than about 20,000 passages in one workspace):** the built-in search compares every passage of the workspace in memory, which is exact and needs no setup. Beyond that size, use MongoDB Atlas:

1. Set `MONGODB_URI` in `.env` to your Atlas address and delete the `MONGODB_URI` line under `api` in `docker-compose.yml`.
2. Create this index named `vector_index` on `document_chunks` (Atlas, Search, JSON editor). `numDimensions` is 384 for the local model and 3072 for Gemini.

```json
{"fields": [
  {"type": "vector", "path": "embedding", "numDimensions": 384, "similarity": "cosine"},
  {"type": "filter", "path": "company_id"}
]}
```

3. Set `VECTOR_SEARCH=atlas` and restart. The `company_id` filter is required: it keeps workspaces apart inside the index. This mode is covered by a unit test of the query, but it has not been run against a live Atlas cluster.

After changing `EMBEDDING_PROVIDER` or its model, run `docker compose exec api python -m app.cli reindex`.

## Backups

```bash
./scripts/backup.sh
```

It saves the whole database, including uploaded files, to `backups/` and keeps the newest 14. Run it every night with `crontab -e`:

```
15 3 * * * cd /root/bizos && ./scripts/backup.sh >> backups/backup.log 2>&1
```

A backup on the same server does not survive losing the server. Copy the folder elsewhere, for example with `rclone` to any storage service. Backups contain personal data: keep them private. Restore, and practise it once before you need it:

```bash
./scripts/restore.sh backups/FILE.gz
```

Keep a copy of `.env` too. Without `JWT_SECRET_KEY`, everyone has to sign in again.

## Update

```bash
./scripts/backup.sh && git pull && docker compose --profile https up -d --build
```

The api finishes running answers and jobs before it stops (up to 30 seconds). To go back, check out the previous version tag and run the same command.

## Watching it

- `GET /api/health/live`: the process runs. `GET /api/health/ready`: it can also reach the database. Point an uptime monitor at the second.
- Logs are one JSON object per line with a `request_id`. The same ID is in the `X-Request-ID` header and in every error, so a client can quote it: `docker compose logs api | grep ID`.
- Set `SENTRY_DSN` to receive unexpected errors. Request bodies, cookies and variable values are removed first.

## Growing

One api container handles many small clients. Measured limits are in [LOAD_TEST.md](LOAD_TEST.md). When you need more:

1. Give the server more memory and CPU.
2. Run background work separately: set `RUN_WORKER=false` for `api` and add a second service with the same image and `command: python -m app.jobs.worker`.
3. Run several api containers. Sessions, limits and jobs live in the database, so no sticky sessions are needed. `MAX_CONCURRENT_CHATS` counts per container.

## Other hosting

Frontend and backend can run on separate platforms: any that run a Dockerfile, with `API_INTERNAL_URL` on the frontend pointing to the backend. The browser must reach only the frontend's domain. Free tiers that sleep make the first visitor wait and stop background work.

## Costs

Check prices before quoting. They change, and several figures below come from third-party lists read in December 2026.

| Item | Estimate |
|---|---|
| Server, 4 vCPU and 8 GB | about €7 to $50 a month depending on provider and region ([Hetzner overview](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/), [DigitalOcean Bangalore sample](https://pcr.cloud-mercato.com/providers/digitalocean/flavors/s-4vcpu-8gb)) |
| AI answers | about $0.13 per 1,000 replies with the default model: measured 1,420 input and 60 output tokens per reply, at $0.075 and $0.30 per million ([third-party price list](https://computeprices.com/providers/groq/models/gpt-oss-20b)). Follow-up and Hindi questions use one more short call |
| Search model | nothing, runs on the server |
| Email | most providers have a free tier for this volume |
| Domain | about $10 to $15 a year |

The real cost per workspace is estimated from measured tokens and shown in Analytics and in the operator panel.

## Billing

Leave `BILLING_PROVIDER=disabled` for a single client. To sell subscriptions, create the products in Stripe or Razorpay in test mode, fill in the keys and plan IDs in `.env`, and point the provider's webhook to `https://YOUR-DOMAIN/api/billing/webhook/stripe` (or `/razorpay`) with these events:

- Stripe: `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
- Razorpay: `subscription.activated`, `charged`, `resumed`, `pending`, `halted`, `cancelled`, `completed`

A failed renewal keeps the paid plan while the provider retries. If the provider gives up without cancelling the subscription, the plan stays: set Stripe's "cancel after failed payments" rule, and check the operator panel now and then.

Plans and limits are in `backend/app/services/plans.py`, public prices in `frontend/lib/pricing.ts`. A test fails if they differ. Both adapters are tested with recorded message formats, not yet against live accounts: run one full test-mode purchase first.
