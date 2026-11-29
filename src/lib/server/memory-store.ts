import type { Role, TeamState, WeekRecord } from "@/lib/engine";
import type { GameRow, GameStatus, GameStore, NewGame, PlayerRow, TeamPatch, TeamRow } from "./store";

/** In-memory GameStore for tests and local experiments. */
export class MemoryGameStore implements GameStore {
  games = new Map<string, GameRow>();
  demand = new Map<string, number[]>();
  teams = new Map<string, TeamRow>();
  states = new Map<string, TeamState>();
  players: PlayerRow[] = [];
  orders: { team_id: string; role: Role; week: number; quantity: number }[] = [];
  records: (WeekRecord & { game_id: string; team_id: string })[] = [];
  private nextId = 1;
  /** Clock used for timestamps; tests can replace it. */
  now = () => Date.now();
  private id(prefix: string) {
    return `${prefix}-${this.nextId++}`;
  }

  async createGame(input: NewGame) {
    const gameId = this.id("game");
    this.games.set(gameId, { ...input.game, id: gameId, status: "setup" });
    this.demand.set(gameId, [...input.demand]);
    for (const t of input.teams) {
      const teamId = this.id("team");
      this.teams.set(teamId, { id: teamId, game_id: gameId, team_number: t.team_number, name: t.name, current_week: 1, week_started_at: null, first_joined_at: null, started_at: null });
      this.states.set(teamId, structuredClone(t.state));
      for (const seat of t.seats) {
        this.players.push({ id: this.id("player"), game_id: gameId, team_id: teamId, role: seat.role, join_code: seat.join_code, user_id: null, display_name: null });
      }
    }
    return gameId;
  }
  async getGame(id: string) {
    return this.games.get(id) ?? null;
  }
  async getDemand(id: string) {
    return this.demand.get(id) ?? [];
  }
  async setGameStatus(id: string, status: GameStatus) {
    this.games.get(id)!.status = status;
  }
  async listTeams(gameId: string) {
    return [...this.teams.values()].filter((t) => t.game_id === gameId);
  }
  async getTeam(id: string) {
    const t = this.teams.get(id);
    return t ? { ...t } : null;
  }
  async getTeamState(id: string) {
    return structuredClone(this.states.get(id)!);
  }
  async getSeatForUser(userId: string) {
    return this.players.findLast((p) => p.user_id === userId) ?? null;
  }
  async listSeats(teamId: string) {
    return this.players.filter((p) => p.team_id === teamId);
  }
  async upsertOrder(teamId: string, role: Role, week: number, quantity: number) {
    const existing = this.orders.find((o) => o.team_id === teamId && o.role === role && o.week === week);
    if (existing) existing.quantity = quantity;
    else this.orders.push({ team_id: teamId, role, week, quantity });
  }
  async listOrders(teamId: string, week: number) {
    return this.orders.filter((o) => o.team_id === teamId && o.week === week).map(({ role, quantity }) => ({ role, quantity }));
  }
  async insertWeekRecords(gameId: string, teamId: string, records: WeekRecord[]) {
    if (this.records.some((r) => r.team_id === teamId && r.week === records[0].week)) return false;
    this.records.push(...records.map((r) => ({ ...r, game_id: gameId, team_id: teamId })));
    return true;
  }
  async saveTeamProgress(teamId: string, state: TeamState, currentWeek: number) {
    this.states.set(teamId, structuredClone(state));
    this.teams.get(teamId)!.current_week = currentWeek;
    this.teams.get(teamId)!.week_started_at = new Date(this.now()).toISOString();
  }

  async claimSeat(joinCode: string, userId: string, displayName: string) {
    const seat = this.players.find((p) => p.join_code === joinCode);
    if (!seat) return "not_found" as const;
    if (seat.user_id && seat.user_id !== userId) return "taken" as const;
    seat.user_id = userId;
    seat.display_name = displayName || seat.display_name;
    return { ...seat };
  }
  async updateTeam(teamId: string, patch: TeamPatch) {
    Object.assign(this.teams.get(teamId)!, patch);
  }

  /** Test helper: claim a seat without any of the join rules. */
  claim(joinCode: string, userId: string) {
    const seat = this.players.find((p) => p.join_code === joinCode);
    if (!seat) throw new Error("no such code");
    seat.user_id = userId;
    return seat;
  }
}
