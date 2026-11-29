-- Teams start by themselves: as soon as all four students have joined, or join_seconds after the
-- first student joined (the computer plays any empty seats). 0 = wait until all four join or the
-- facilitator starts the team. Safe to run more than once.

alter table public.games add column if not exists join_seconds int not null default 60
  check (join_seconds between 0 and 600);

alter table public.teams add column if not exists first_joined_at timestamptz;
alter table public.teams add column if not exists started_at timestamptz;

-- Existing games: teams in games that already started count as started.
update public.teams t
   set started_at = coalesce(t.week_started_at, g.started_at, now())
  from public.games g
 where g.id = t.game_id and g.status in ('running', 'finished') and t.started_at is null;

update public.teams t
   set first_joined_at = (select min(p.joined_at) from public.players p where p.team_id = t.id)
 where t.first_joined_at is null;

-- Students now join through the website's server (POST /api/join), which applies the start rules.
-- Push seat changes to the facilitator's page live.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'players'
  ) then
    alter publication supabase_realtime add table public.players;
  end if;
end $$;
