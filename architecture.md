# Architecture

How the Beer Game website is built, and why.

## Overview

```
 Students' phones / laptops          Facilitator's laptop
 /join  /play  /results              /facilitator  /facilitator/games/[id]  /results
        │   ▲                                 │   ▲
        │   │ reads (RLS-filtered)            │   │
        │   │ + realtime pushes               │   │
        ▼   │                                 ▼   │
 ┌──────────────────────────────────────────────────────────┐
 │ Next.js on Vercel                                        │
 │  API routes  /api/games  /api/turn  /api/teams/[id]/...  │
 │      │                                                   │
 │      ▼                                                   │
 │  game-service.ts ──► engine (pure TypeScript)            │
 │      │                                                   │
 │      ▼                                                   │
 │  SupabaseGameStore (service role key)                    │
 └──────┬───────────────────────────────────────────────────┘
        ▼
 ┌──────────────────────────────────────────────────────────┐
 │ Supabase: Postgres + Auth + Realtime                     │
 └──────────────────────────────────────────────────────────┘
```

- **Reads** come straight from the browser using the public (publishable) key. Row level security
  decides what each person may see.
- **Writes** go through the website's API routes, which check who is calling, apply the game rules
  with the engine, and write with the service role key.
- **Live updates** use Supabase Realtime: pages subscribe to changes on `teams`, `games`, `orders`
  and `week_records`, and reload. Pages also poll every 10 seconds as a fallback.

## Layers

### 1. Engine (`src/lib/engine`)

Pure functions, no I/O, fully unit tested. Everything about how the game works lives here.

| File | Purpose |
| --- | --- |
| `types.ts` | `Role`, `GameSettings`, `TeamState` (JSON-safe chain state), `WeekRecord` |
| `simulate.ts` | `defaultSettings`, `validateSettings`, `initialTeamState`, `playWeek`, `previewWeek`, `supplyLine`, `playGame` |
| `analysis.ts` | `summariseTeam`: total cost per role and team, bullwhip ratio, max order/backlog/stock |
| `flow.ts` | `chainSnapshot`: rebuilds stock and every order/shipment in transit for any week from `WeekRecord`s alone |
| `bots.ts` | `BotTeam`: Sterman-style "typical human" ordering, used by tests and `npm run simulate` |

**One week (`playWeek`)**, all four stages at the same time from the start-of-week state:

1. Goods arrive from upstream (head of `incomingShipments`).
2. An order arrives from downstream (head of `incomingOrders`; the retailer gets customer demand).
3. Ship `min(inventory, incoming order + backlog)`; the rest becomes backlog.
4. Each player's order joins the upstream partner's `incomingOrders` (the factory's goes to
   `supplierOrders`). Each shipment joins the downstream partner's `incomingShipments`. The supplier
   ships every factory order in full when it arrives.
5. Cost = inventory × holding cost + backlog × backlog cost.

Pipelines are arrays whose length equals the delay; index 0 arrives next week. Because steps 1 to 3
don't depend on this week's orders, `previewWeek` can show a player exactly what happens this week
*before* they order, which matches the classic board game.

### 2. Server (`src/lib/server`)

- **`game-service.ts`** holds every rule about who may do what and when:
  `createGame`, `joinGame`, `setGameStatus`, `getMyTurn`, `submitOrder`, `fillMissingOrders`,
  `autoOrderIfExpired` (the timer "tick"), and the internal `startTeam` and `tryAdvance`.
- **`store.ts`** defines the `GameStore` interface. `SupabaseGameStore` implements it with the
  service role client; `MemoryGameStore` implements it in memory for tests. This keeps the rules
  testable without a database.
- **`http.ts`** creates the service role client (server only), turns the browser's Bearer token into
  a user (`requireUser`, optionally requiring a non-anonymous facilitator) and converts errors to
  JSON.

**Advancing a week.** After any order is saved, `tryAdvance` checks whether all four roles have
ordered for the team's current week. If so it loads `team_state`, runs `playWeek`, inserts four
`week_records` rows, then saves the new state and bumps `teams.current_week` (resetting
`week_started_at`). The primary key on `week_records (team_id, role, week)` means if two requests
race, only one records the week; the other sees a unique-violation and stops. When every team has
played all weeks, the game is marked `finished`.

**Starting teams.** Each team starts on its own as soon as all four seats are taken (checked in
`joinGame`), or when the facilitator presses START, either for one team (`startTeamNow`) or for all
teams (`setGameStatus("running")`), even if nobody has joined. The game becomes `running` when its
first team starts. Seats nobody has joined are played by the computer: whenever a student orders,
empty seats immediately order what their customer ordered. A team with no students at all is played
entirely by the computer, one week per tick (the facilitator's page ticks it every ~3 seconds). A
student can still take an empty seat after the team started.

**Order timer.** Each game has `turn_seconds` (default 20, 0 = off). Vercel has no background jobs,
so open pages (any player in the team, or the facilitator's game page) call
`POST /api/teams/[id]/tick` when their countdown reaches zero. The server checks the time with its
own clock and, if expired, orders for every missing player exactly what their customer ordered that
week, then advances.

### 3. API routes (`src/app/api`)

| Route | Who | Does |
| --- | --- | --- |
| `POST /api/games` | Facilitator | Create a game, demand, teams, `team_state`, seats with join codes |
| `POST /api/games/[id]/status` | Facilitator | START all teams that haven't started (`running`), or end the game (`finished`) |
| `POST /api/teams/[id]/start` | Facilitator | START one team now |
| `POST /api/teams/[id]/fill` | Facilitator | Order for absent players now and advance |
| `POST /api/join` | Student (anonymous) | Take a seat with a join code; starts the team if all four are in |
| `POST /api/teams/[id]/tick` | Team player or facilitator | Auto-order if the order timer has run out; play a week for a team with no students |
| `GET /api/turn` | Student | Seat, game, team, this week's preview, own order, who's still to order, own pipeline, timer |
| `POST /api/turn` | Student | Place or change this week's order |

Route handlers are thin: authenticate, parse, call `game-service`.

### 4. Pages (`src/app`)

All pages are client components that read with the browser Supabase client and write through
`api()` (which attaches the user's access token).

| Page | Who | Shows |
| --- | --- | --- |
| `/` | Everyone | Choose student or facilitator |
| `/join` | Student | Join code + name → anonymous sign-in → `POST /api/join` → `/play` |
| `/play` | Student | Waiting screen (how many teammates joined) until the team starts; then role and team, this week's numbers, order box with countdown, own pipeline, live charts of own orders, net inventory and shipments |
| `/facilitator` | Facilitator | Email sign-in/up, list of games, create-game form (teams, weeks, delays, costs, starting stock, timer, demand pattern) |
| `/facilitator/games/[id]` | Facilitator | Printable join codes, who joined, who ordered, per-team countdown, START (all or one team), end, fill missing orders |
| `/results/[id]` | Facilitator anytime; students once finished | Cost by team and role, average cost and bullwhip ratio per role, per-team flow replay and four-role charts |

`ChainFlow` draws the chain as SVG from `chainSnapshot`. Each item in transit keeps a stable id
(`g-<to>-<shippedWeek>` / `o-<from>-<placedWeek>`), so stepping the week makes React move the same
element one slot along with a CSS transition.

## Data model (Supabase)

Migrations in `supabase/migrations`, run in order:

| Table | Holds | Who can read (RLS) |
| --- | --- | --- |
| `games` | Settings, status, `turn_seconds` | Facilitator who owns it; players in it |
| `game_demand` | Customer demand per week | Facilitator; players only after `finished` |
| `teams` | Number, name, `current_week`, `week_started_at`, `first_joined_at`, `started_at` | Facilitator; players in the game |
| `team_state` | Engine `TeamState` as JSON | Facilitator only |
| `players` | Seat per team and role, join code, claimed `user_id`, name | Facilitator; own seat; everyone after `finished` |
| `orders` | Orders for the current week | Facilitator; own orders |
| `week_records` | One row per player per week; every chart reads this | Own role during play; facilitator always; everyone in the game after `finished` |

Helper functions (`is_facilitator`, `is_player_in_game`, `is_my_seat`, `is_game_finished`) are
`security definer` so policies don't recurse. `claim_seat(code, name)` lets an anonymous student
take an unclaimed seat; the website now joins through `POST /api/join` instead so the start rules
run on the server (the function is kept for compatibility). `20261128000001_api_grants.sql` grants table access to the API roles, which
newer Supabase projects don't do automatically.

## Auth

- **Facilitator**: Supabase email + password. API routes that change games require a
  non-anonymous user, and `game-service` checks the game belongs to them.
- **Students**: Supabase anonymous sign-in (must be enabled in Supabase Auth settings), then
  `POST /api/join`. No accounts or emails.

## Information hiding (the point of the game)

During play a student can read only: their own seat, their game's settings and team list, their own
orders and `week_records`, and (through `/api/turn`) their own preview, pipeline and which roles
haven't ordered yet, never quantities. Customer demand, `team_state` and other roles' records open
only when the game is `finished`. Keep it that way when adding features.

## Configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser + server | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser + server | Publishable key, RLS-limited |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only (Vercel env) | Full access for API routes |

Supabase settings: anonymous sign-ins on, email on, Site URL and redirect URLs set to the Vercel
address.

## Testing

- `src/lib/engine/*.test.ts`: equilibrium, delays, backlog, cost, conservation of goods, preview
  matches play, flow rebuild matches engine state for several delay settings, bullwhip appears with
  bots.
- `src/lib/server/game-service.test.ts`: game creation, join codes, ordering and advancing, races,
  absent players, auto-finish, order timer, permissions. Uses `MemoryGameStore`.
- RLS rules were checked against Postgres (PGlite) with stub Supabase auth; there is no automated
  database test in the repo yet.

## Known limits

- The order timer only fires while someone in the game has a page open (the facilitator's game page
  covers all teams).
- Students joining is not broadcast in realtime; the facilitator page polls every 10 seconds.
- A device holds one Supabase session: a student joining on the facilitator's browser signs the
  facilitator out.
