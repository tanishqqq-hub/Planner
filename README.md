# Personal Life Planner

Local-first life planning SaaS: tasks, habits, goals, calendar, water, sleep, focus timer, journal, reading, fitness, nutrition logging, analytics. Sign in with email/password — data lives in your browser (IndexedDB) and syncs to your account (Postgres) across devices; a small Node proxy handles food-database APIs so API keys never reach the client.

## Quick start

```bash
npm install
npm run dev        # API on :8787 + web app on :5173
```

Open http://localhost:5173

Environment (root `.env`):

- `DATABASE_URL` — Postgres (Neon) connection string; enables sign-in + cloud sync.
- `JWT_SECRET` — long random string signing session cookies (required with `DATABASE_URL`).
- `USDA_API_KEY` — optional; enables USDA FoodData Central (Open Food Facts is the primary source and needs no key).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Run API + client together |
| `npm run build` | Typecheck + build client and server |
| `npm start` | Serve the built app (API also serves `client/dist`) |
| `npm run typecheck` | `tsc --noEmit` for client and server |
| `npm run lint` | ESLint (zero warnings allowed) |
| `npm test` | Vitest unit tests (client domain + server sync merge) |
| `npm run test:e2e` | Playwright e2e (mocks `/api/food/*`; run `npx playwright install chromium` once) |
| `npm run verify` | lint + typecheck + unit tests + build |

## Architecture

- `client/` — React 18 + TypeScript + Vite SPA. React Router (hash-free), design system ported from `planner.html`.
  - `src/domain/` — pure logic (dates, tasks, habits, goals, nutrition, analytics) — fully unit-tested.
  - `src/db/` — IndexedDB (`life-planner` v1) via `idb`; serialized write queue; `useSyncExternalStore` hooks.
  - `src/features/` — one page per module (14 routes).
- `server/` — Express + tsx. `/api/health`, `/api/food/search`, `/api/food/detail`; TTL cache, rate limiting (120 req/15 min per IP), Indian-synonym query expansion, serves built client in production.

## Design rules baked in

- No `alert`/`prompt`/`confirm` — custom Dialog + toast instead.
- Focus timer completion plays an audible chime (WebAudio, unlocked on first interaction) and can raise a desktop notification.
- Empty app by default — demo data is opt-in from Settings.
- Dates are always local `YYYY-MM-DD` (never `toISOString()` slicing).
- Nutrition shows `—` / "No reliable match" when data is missing; values are never invented.
- Export JSON/CSV and import with validation + preview; Settings can reset everything.
- Provider outages return `503` so the UI says "unavailable", not "no match".
