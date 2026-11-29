import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role, TeamState, WeekRecord } from "@/lib/engine";
import type { GameRow, GameStatus, GameStore, NewGame, PlayerRow, TeamPatch, TeamRow } from "./store";

/** GameStore backed by Supabase, using the service role client (bypasses row level security). */
export class SupabaseGameStore implements GameStore {
  constructor(private db: SupabaseClient) {}

  async createGame(input: NewGame): Promise<string> {
    const { data: game, error } = await this.db.from("games").insert(input.game).select("id").single();
    if (error) throw error;
    const gameId = game.id as string;
    try {
      await must(this.db.from("game_demand").insert({ game_id: gameId, demand: input.demand }));
      const { data: teams, error: teamErr } = await this.db
        .from("teams")
        .insert(input.teams.map((t) => ({ game_id: gameId, team_number: t.team_number, name: t.name })))
        .select("id, team_number");
      if (teamErr) throw teamErr;
      const idByNumber = new Map(teams.map((t) => [t.team_number as number, t.id as string]));
      await must(
        this.db.from("team_state").insert(input.teams.map((t) => ({ team_id: idByNumber.get(t.team_number), state: t.state }))),
      );
      await must(
        this.db.from("players").insert(
          input.teams.flatMap((t) =>
            t.seats.map((s) => ({ game_id: gameId, team_id: idByNumber.get(t.team_number), role: s.role, join_code: s.join_code })),
          ),
        ),
      );
    } catch (e) {
      await this.db.from("games").delete().eq("id", gameId); // cascades to everything above
      throw e;
    }
    return gameId;
  }

  async getGame(gameId: string) {
    const { data, error } = await this.db.from("games").select("*").eq("id", gameId).maybeSingle();
    if (error) throw error;
    return data as GameRow | null;
  }

  async getDemand(gameId: string) {
    const { data, error } = await this.db.from("game_demand").select("demand").eq("game_id", gameId).single();
    if (error) throw error;
    return data.demand as number[];
  }

  async setGameStatus(gameId: string, status: GameStatus) {
    const stamp = status === "running" ? { started_at: new Date().toISOString() } : status === "finished" ? { finished_at: new Date().toISOString() } : {};
    await must(this.db.from("games").update({ status, ...stamp }).eq("id", gameId));
  }

  async listTeams(gameId: string) {
    const { data, error } = await this.db.from("teams").select("*").eq("game_id", gameId).order("team_number");
    if (error) throw error;
    return data as TeamRow[];
  }

  async getTeam(teamId: string) {
    const { data, error } = await this.db.from("teams").select("*").eq("id", teamId).maybeSingle();
    if (error) throw error;
    return data as TeamRow | null;
  }

  async getTeamState(teamId: string) {
    const { data, error } = await this.db.from("team_state").select("state").eq("team_id", teamId).single();
    if (error) throw error;
    return data.state as TeamState;
  }

  async getSeatForUser(userId: string) {
    const { data, error } = await this.db
      .from("players")
      .select("*")
      .eq("user_id", userId)
      .order("joined_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data as PlayerRow | null;
  }

  async listSeats(teamId: string) {
    const { data, error } = await this.db.from("players").select("*").eq("team_id", teamId);
    if (error) throw error;
    return data as PlayerRow[];
  }

  async claimSeat(joinCode: string, userId: string, displayName: string) {
    const { data: seat, error } = await this.db.from("players").select("*").eq("join_code", joinCode).maybeSingle();
    if (error) throw error;
    if (!seat) return "not_found" as const;
    if (seat.user_id && seat.user_id !== userId) return "taken" as const;
    // Only take the seat if it is still free (or already ours), so two students can't both get it.
    const { data, error: updErr } = await this.db
      .from("players")
      .update({ user_id: userId, display_name: displayName || seat.display_name, joined_at: seat.joined_at ?? new Date().toISOString() })
      .eq("id", seat.id)
      .or(`user_id.is.null,user_id.eq.${userId}`)
      .select("*")
      .maybeSingle();
    if (updErr) throw updErr;
    return data ? (data as PlayerRow) : ("taken" as const);
  }

  async updateTeam(teamId: string, patch: TeamPatch) {
    await must(this.db.from("teams").update(patch).eq("id", teamId));
  }

  async upsertOrder(teamId: string, role: Role, week: number, quantity: number) {
    await must(
      this.db.from("orders").upsert({ team_id: teamId, role, week, quantity, submitted_at: new Date().toISOString() }),
    );
  }

  async listOrders(teamId: string, week: number) {
    const { data, error } = await this.db.from("orders").select("role, quantity").eq("team_id", teamId).eq("week", week);
    if (error) throw error;
    return data as { role: Role; quantity: number }[];
  }

  async insertWeekRecords(gameId: string, teamId: string, records: WeekRecord[]) {
    const { error } = await this.db.from("week_records").insert(
      records.map((r) => ({
        game_id: gameId,
        team_id: teamId,
        role: r.role,
        week: r.week,
        incoming_order: r.incomingOrder,
        received: r.received,
        shipped: r.shipped,
        inventory: r.inventory,
        backlog: r.backlog,
        net_inventory: r.netInventory,
        order_qty: r.order,
        week_cost: r.weekCost,
        cumulative_cost: r.cumulativeCost,
      })),
    );
    if (error?.code === "23505") return false; // unique violation: week already recorded
    if (error) throw error;
    return true;
  }

  async saveTeamProgress(teamId: string, state: TeamState, currentWeek: number) {
    await must(this.db.from("team_state").update({ state, updated_at: new Date().toISOString() }).eq("team_id", teamId));
    await must(this.db.from("teams").update({ current_week: currentWeek, week_started_at: new Date().toISOString() }).eq("id", teamId));
  }
}

async function must(query: PromiseLike<{ error: unknown }>) {
  const { error } = await query;
  if (error) throw error;
}
