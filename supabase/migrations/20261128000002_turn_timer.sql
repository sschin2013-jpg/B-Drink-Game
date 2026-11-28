-- Per-week order timer: if a player hasn't ordered this many seconds after their team's week
-- started, the computer orders for them (what their customer ordered that week). 0 turns it off.
-- Safe to run more than once.

alter table public.games add column if not exists turn_seconds int not null default 20
  check (turn_seconds between 0 and 600);

alter table public.teams add column if not exists week_started_at timestamptz;

-- Games already running: start the clock now.
update public.teams t set week_started_at = now()
  from public.games g
 where g.id = t.game_id and g.status = 'running' and t.week_started_at is null;
