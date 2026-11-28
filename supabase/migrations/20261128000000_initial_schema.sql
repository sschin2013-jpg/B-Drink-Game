-- Beer Game: initial database schema for Supabase (Postgres).
--
-- Who is who:
--   * The facilitator signs in with a normal Supabase account (email).
--   * Students sign in anonymously (Supabase anonymous sign-in) and claim a seat with a join code.
--
-- Reads happen straight from the browser and are limited by row level security (RLS):
--   * During play a student can only read their own role's weekly numbers.
--   * Once the game is finished, everyone in the game can read every team's numbers for the debrief.
--   * Nobody but the facilitator can read the customer demand schedule or a team's full chain state.
-- Writes (submitting orders, advancing weeks) go through the website's server, which uses the
-- service role key and the tested game engine in src/lib/engine.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create type public.game_status as enum ('setup', 'running', 'finished');
create type public.chain_role as enum ('retailer', 'wholesaler', 'distributor', 'factory');

create table public.games (
  id              uuid primary key default gen_random_uuid(),
  facilitator_id  uuid not null references auth.users (id) on delete cascade,
  name            text not null,
  status          public.game_status not null default 'setup',
  weeks           int not null default 30 check (weeks between 1 and 100),
  order_delay     int not null default 2 check (order_delay between 1 and 10),
  shipping_delay  int not null default 2 check (shipping_delay between 1 and 10),
  holding_cost    numeric(10, 2) not null default 0.5 check (holding_cost >= 0),
  backlog_cost    numeric(10, 2) not null default 1 check (backlog_cost >= 0),
  initial_inventory int not null default 12 check (initial_inventory >= 0),
  initial_pipeline  int not null default 4 check (initial_pipeline >= 0),
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz
);

-- Kept apart from games so students can never see upcoming customer demand.
create table public.game_demand (
  game_id  uuid primary key references public.games (id) on delete cascade,
  demand   int[] not null check (array_position(demand, null) is null)
);

create table public.teams (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.games (id) on delete cascade,
  team_number   int not null check (team_number between 1 and 20),
  name          text not null,
  -- The next week this team will play (1-based). weeks + 1 means the team has finished.
  current_week  int not null default 1,
  unique (game_id, team_number)
);

-- The whole chain's state (engine TeamState as JSON). Facilitator and server only, because it
-- reveals teammates' stock and orders.
create table public.team_state (
  team_id  uuid primary key references public.teams (id) on delete cascade,
  state    jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.players (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.games (id) on delete cascade,
  team_id       uuid not null references public.teams (id) on delete cascade,
  role          public.chain_role not null,
  -- Short code the facilitator hands out, e.g. "T3-RET-7K2".
  join_code     text not null unique,
  user_id       uuid references auth.users (id) on delete set null,
  display_name  text,
  joined_at     timestamptz,
  unique (team_id, role)
);
create index players_user_id_idx on public.players (user_id);

-- Orders placed for the team's current week. When all four exist, the server plays the week.
create table public.orders (
  team_id       uuid not null references public.teams (id) on delete cascade,
  role          public.chain_role not null,
  week          int not null,
  quantity      int not null check (quantity >= 0 and quantity <= 10000),
  submitted_at  timestamptz not null default now(),
  primary key (team_id, role, week)
);

-- What happened to each player each week. Every chart reads from here.
create table public.week_records (
  game_id          uuid not null references public.games (id) on delete cascade,
  team_id          uuid not null references public.teams (id) on delete cascade,
  role             public.chain_role not null,
  week             int not null,
  incoming_order   int not null,
  received         int not null,
  shipped          int not null,
  inventory        int not null,
  backlog          int not null,
  net_inventory    int not null,
  order_qty        int not null,
  week_cost        numeric(12, 2) not null,
  cumulative_cost  numeric(12, 2) not null,
  created_at       timestamptz not null default now(),
  primary key (team_id, role, week)
);
create index week_records_game_idx on public.week_records (game_id);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer so policies don't recurse through RLS)
-- ---------------------------------------------------------------------------

create function public.is_facilitator(p_game_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from games g where g.id = p_game_id and g.facilitator_id = auth.uid());
$$;

create function public.is_player_in_game(p_game_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from players p where p.game_id = p_game_id and p.user_id = auth.uid());
$$;

create function public.is_my_seat(p_team_id uuid, p_role public.chain_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from players p where p.team_id = p_team_id and p.role = p_role and p.user_id = auth.uid()
  );
$$;

create function public.is_game_finished(p_game_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from games g where g.id = p_game_id and g.status = 'finished');
$$;

-- ---------------------------------------------------------------------------
-- Row level security. The service role (website server) bypasses all of this.
-- ---------------------------------------------------------------------------

alter table public.games        enable row level security;
alter table public.game_demand  enable row level security;
alter table public.teams        enable row level security;
alter table public.team_state   enable row level security;
alter table public.players      enable row level security;
alter table public.orders       enable row level security;
alter table public.week_records enable row level security;

-- games: facilitator manages their own; players can read the game they're in (costs, delays, status).
create policy games_facilitator_all on public.games
  for all to authenticated
  using (facilitator_id = auth.uid()) with check (facilitator_id = auth.uid());
create policy games_player_read on public.games
  for select to authenticated using (public.is_player_in_game(id));

-- game_demand: facilitator only; students see it after the game in the debrief.
create policy demand_facilitator_all on public.game_demand
  for all to authenticated
  using (public.is_facilitator(game_id)) with check (public.is_facilitator(game_id));
create policy demand_read_after_game on public.game_demand
  for select to authenticated
  using (public.is_game_finished(game_id) and public.is_player_in_game(game_id));

-- teams: facilitator manages; players can see team names and current week.
create policy teams_facilitator_all on public.teams
  for all to authenticated
  using (public.is_facilitator(game_id)) with check (public.is_facilitator(game_id));
create policy teams_player_read on public.teams
  for select to authenticated using (public.is_player_in_game(game_id));

-- team_state: facilitator read only (the server writes it).
create policy team_state_facilitator_read on public.team_state
  for select to authenticated
  using (exists (select 1 from teams t where t.id = team_id and public.is_facilitator(t.game_id)));

-- players: facilitator manages seats; a student sees their own seat, and everyone after the game.
create policy players_facilitator_all on public.players
  for all to authenticated
  using (public.is_facilitator(game_id)) with check (public.is_facilitator(game_id));
create policy players_self_read on public.players
  for select to authenticated using (user_id = auth.uid());
create policy players_read_after_game on public.players
  for select to authenticated
  using (public.is_game_finished(game_id) and public.is_player_in_game(game_id));

-- orders: a student sees only their own; facilitator sees all in their games.
create policy orders_self_read on public.orders
  for select to authenticated using (public.is_my_seat(team_id, role));
create policy orders_facilitator_read on public.orders
  for select to authenticated
  using (exists (select 1 from teams t where t.id = team_id and public.is_facilitator(t.game_id)));

-- week_records: own role during play, everything in the game once finished, facilitator always.
create policy records_self_read on public.week_records
  for select to authenticated using (public.is_my_seat(team_id, role));
create policy records_read_after_game on public.week_records
  for select to authenticated
  using (public.is_game_finished(game_id) and public.is_player_in_game(game_id));
create policy records_facilitator_read on public.week_records
  for select to authenticated using (public.is_facilitator(game_id));

-- ---------------------------------------------------------------------------
-- Claiming a seat with a join code (callable from the browser after anonymous sign-in)
-- ---------------------------------------------------------------------------

create function public.claim_seat(p_join_code text, p_display_name text default null)
returns public.players
language plpgsql security definer set search_path = public as $$
declare
  seat players;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  select * into seat from players where join_code = upper(trim(p_join_code)) for update;
  if not found then
    raise exception 'That join code does not exist';
  end if;
  if seat.user_id is not null and seat.user_id <> auth.uid() then
    raise exception 'Someone has already joined with that code';
  end if;
  update players
     set user_id = auth.uid(),
         display_name = coalesce(nullif(trim(p_display_name), ''), display_name),
         joined_at = coalesce(joined_at, now())
   where id = seat.id
  returning * into seat;
  return seat;
end;
$$;

revoke all on function public.claim_seat(text, text) from public;
grant execute on function public.claim_seat(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: push changes to open browsers (still filtered by the RLS policies above)
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.games, public.teams, public.week_records, public.orders;
