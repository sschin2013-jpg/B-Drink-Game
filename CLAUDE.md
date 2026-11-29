# CLAUDE.md

Guidance for Claude (and other contributors) working in this repository.

## What this is

A classroom **Beer Game** website. Up to ~5 teams of 4 students (Retailer, Wholesaler, Distributor,
Factory) play 30 weeks; the only decision is the weekly order quantity. A facilitator sets demand,
costs and delays. The goal is to let students experience the **bullwhip effect**. See
[architecture.md](architecture.md) for how it fits together.

Stack: Next.js 15 (App Router, TypeScript) · Supabase (Postgres, Auth, Realtime) · Recharts ·
Tailwind CSS 4 · Vitest · hosted on Vercel (deploys automatically from `main`).

## Commands

```bash
npm install
npm test             # Vitest: engine + server logic (fast, no database needed)
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint
npm run simulate     # 30-week game with simulated players, prints bullwhip results
npm run dev          # local site at http://localhost:3000 (needs .env.local)
npx next build       # production build
```

Before opening a PR, run `npm test`, `npm run typecheck`, `npm run lint` and a build.
A build without real Supabase settings works with placeholders:
`NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=x npx next build`.

## Layout

| Path | What lives there |
| --- | --- |
| `src/lib/engine/` | Pure game logic, no I/O. `simulate.ts` (week step, preview), `flow.ts` (rebuild chain for animation), `analysis.ts` (costs, bullwhip ratio), `bots.ts` (simulated players) |
| `src/lib/server/` | Server-only logic. `game-service.ts` (all game rules), `store.ts` (GameStore interface + row types), `supabase-store.ts`, `memory-store.ts` (tests), `http.ts` (auth + error handling for routes) |
| `src/app/api/` | Thin route handlers that call `game-service` |
| `src/app/` pages | `/` home, `/join`, `/play` (student), `/facilitator`, `/facilitator/games/[id]`, `/results/[id]` |
| `src/components/` | `ChainFlow` (animated SVG chain), `LineChartCard`, `StatusBadge` |
| `src/lib/supabase/` | Browser Supabase client, `api()` helper that sends the user's token, `useFacilitator` |
| `supabase/migrations/` | SQL schema, run in order |

## Rules that matter

- **Keep the engine pure.** `src/lib/engine` must not import React, Next or Supabase. Every rule
  change goes there first, with a test. The flow tests check `chainSnapshot` against the engine's
  real state, so keep the two in step.
- **All writes go through the server.** Browsers only read (row level security limits what).
  Joining (`/api/join`), submitting orders, advancing weeks, creating games and starting teams happen in
  `game-service.ts` via API routes using the service role key.
- **Students must not see other roles' numbers or future demand while playing.** That is what makes
  the bullwhip effect appear. Don't add reads or API fields that leak teammates' data, `team_state`,
  or `game_demand` to students before the game is `finished`.
- **Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser.** Only `src/lib/server/http.ts` reads it
  (it imports `server-only`). Never commit `.env*` files except `.env.example`.
- **Database changes are new migration files**, never edits to old ones. Name them
  `YYYYMMDDHHMMSS_description.sql`, make them safe to run twice (`if not exists`, idempotent
  grants), and remember the owner runs them by hand in the Supabase SQL Editor before merging the
  PR that needs them. Say so in the PR description. New tables also need grants (see
  `20261128000001_api_grants.sql`) and RLS policies.
- **Game logic tests use `MemoryGameStore`.** Add a test there for any change to
  `game-service.ts`; keep `SupabaseGameStore` behaviour identical.
- **Next.js 15 route params are Promises** (`ctx.params: Promise<{ id: string }>`, `use(params)` in
  client pages). Page files may only export the page component; put shared components in
  `src/components/`.
- **No background jobs on Vercel.** Timed behaviour (the order timer, computer-only teams) is triggered by open pages
  calling `/api/teams/[id]/tick`; the server always re-checks the time itself.

## Domain vocabulary

- **Upstream** = towards the Factory (orders flow upstream). **Downstream** = towards customers
  (goods flow downstream). `ROLES` is ordered retailer → factory.
- **Order delay** / **shipping delay**: separate settings, default 2 weeks each. The factory orders
  from an unlimited raw material supplier with the same delays.
- **Net inventory** = inventory − backlog. **Supply line** = ordered but not yet received.
- **Bullwhip ratio** = variance of a role's orders ÷ variance of customer demand.
- **Classic start**: 12 units on hand per stage, 4 in every pipeline slot, demand 4 → 8 in week 5.

## Writing style

The facilitator and students are not developers. Keep UI text plain and short, use full sentences,
and explain numbers (what a chart shows, what a cost is per). Use the role colours in
`src/lib/types.ts` (`ROLE_COLORS`) consistently.
