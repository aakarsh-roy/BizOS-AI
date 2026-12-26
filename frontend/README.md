# Web app

Next.js app with the public site, login, first-time setup and the dashboard.

```bash
npm install
cp .env.example .env.local
npm run dev          # http://localhost:3000, needs the backend on port 8000
```

| Command | What it does |
|---|---|
| `npm run build` then `npm start` | Production server from `.next/standalone` (set `PORT` and `HOSTNAME` if needed) |
| `npm run lint`, `npm run typecheck`, `npm test` | Checks that must pass before merging |

## Where things are

| Path | Content |
|---|---|
| `app/(site)` | Landing page, privacy, terms |
| `app/(auth)`, `app/onboarding`, `app/(app)` | Login screens, setup, dashboard |
| `app/api/[...path]` | Forwards `/api` to the backend at `API_INTERNAL_URL` |
| `components/ui` | Design system. Read `docs/internal/DESIGN.md` before building a screen |
| `lib/api.ts`, `hooks/use-api.ts` | API client and data loading |
| `lib/pricing.ts` | Prices on the public page |
| `proxy.ts` | Content security policy |
