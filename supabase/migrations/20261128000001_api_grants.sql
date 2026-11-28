-- Newer Supabase projects don't automatically let the website's API roles use new tables.
-- These grants give the server (service_role) full access and signed-in users read access.
-- What each user can actually see is still limited by the row level security policies.
-- Safe to run more than once.

grant usage on schema public to anon, authenticated, service_role;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.games, public.game_demand, public.teams, public.players to authenticated;
grant execute on function public.is_facilitator(uuid), public.is_player_in_game(uuid),
  public.is_my_seat(uuid, public.chain_role), public.is_game_finished(uuid),
  public.claim_seat(text, text) to authenticated;
