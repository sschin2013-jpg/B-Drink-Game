# B-Drink-Game: a classroom Beer Game

A web version of the classic supply chain Beer Game. Students play one of four roles in a team:
**Retailer, Wholesaler, Distributor, Factory**. Each week the only decision is how many units to order
from the partner upstream. A facilitator sets customer demand, costs and delays, and up to 5 teams play
at once for 30 weeks. The point is to experience the bullwhip effect: small changes in customer demand
grow into big swings in orders and stock further up the chain.

## Status

- [x] **Step 1: game engine and database**
- [x] **Step 2: facilitator and student screens with live updates**
- [x] **Step 3: supply chain flow animation and end-of-game debrief**
- [ ] Step 4: deploy and dry run

## Tech

- [Next.js](https://nextjs.org) + TypeScript for the website
- [Supabase](https://supabase.com) (Postgres + Realtime) for the database and live updates
- Recharts for charts
- Hosted on Vercel

## How a week works

Every partner acts at the same time each week:

1. Goods arrive from upstream (they were shipped `shipping delay` weeks ago).
2. An order arrives from downstream (it was placed `order delay` weeks ago). The retailer gets customer demand.
3. Ship as much as possible of the new order plus any backlog. Whatever can't be shipped becomes backlog.
4. The player places an order upstream.
5. Pay holding cost on stock left over and backlog cost on unfilled orders.

The factory orders from an unlimited raw material supplier: those orders take the order delay to
arrive and the shipping delay to come back as finished goods. Classic starting point: 12 units on
hand at each stage, 4 units in every pipeline slot, and customer demand of 4 a week that steps up to 8 in week 5.

The engine lives in [`src/lib/engine`](src/lib/engine) and has no dependencies, so it is easy to test.

## Running locally

```bash
npm install
npm test            # engine tests
npm run simulate    # plays a 30-week game with simulated players and prints the bullwhip results
npm run dev         # website at http://localhost:3000
```

## Screens

| Page | Who | What it does |
| --- | --- | --- |
| `/facilitator` | Facilitator | Sign in, create a game (teams, weeks, delays, costs, starting stock, customer demand) |
| `/facilitator/games/[id]` | Facilitator | Join codes to print, who has joined, who has ordered this week, start and end the game, fill orders for absent students |
| `/join` | Student | Enter a join code and name. No account needed |
| `/play` | Student | This week's numbers, place an order, own goods and orders in transit, live charts of own orders, inventory/backlog and shipments |
| `/results/[id]` | Facilitator any time (live); students once the game ends | Cost by team and role, average cost and bullwhip ratio per role, animated flow replay of each team's chain, all four roles' charts |

Each week a student first sees what arrived, what their customer ordered and what they shipped, then decides
how much to order. The team moves to the next week as soon as all four players have ordered. If someone hasn't
ordered within the game's time limit (default 20 seconds, set per game, 0 = off), the computer orders for them:
exactly what their customer ordered that week.

## Database

The schema is in [`supabase/migrations`](supabase/migrations). To set it up:

1. Create a free project at [supabase.com](https://supabase.com).
2. In **Authentication → Sign In / Providers**, turn on **Anonymous sign-ins** (students) and **Email** (facilitator).
3. Open the **SQL Editor** and run each file in `supabase/migrations` in order (or use `supabase db push` with the Supabase CLI).
4. Copy `.env.example` to `.env.local` and fill in the project URL and keys from **Project Settings → API**.

| Table | What it holds | Who can read it |
| --- | --- | --- |
| `games` | Facilitator settings: weeks, delays, costs, starting stock, status | Facilitator, and players in the game |
| `game_demand` | Customer demand for every week | Facilitator; players only after the game |
| `teams` | Team names and the week each team is on | Facilitator, players in the game |
| `team_state` | The whole chain's state, used by the engine | Facilitator only |
| `players` | One seat per team and role, with its join code | Facilitator; a student sees their own seat |
| `orders` | Orders placed for the current week | Facilitator; a student sees their own |
| `week_records` | Every player's numbers for every week. All charts read this | Own role during play; everyone after the game |

Students sign in anonymously and claim a seat with the join code the facilitator hands out.
Submitting orders and advancing weeks happen on the server, using the engine above.
