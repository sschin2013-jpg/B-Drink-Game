import type { GameSettings, Role, TeamState, WeekRecord } from "@/lib/engine";

export type GameStatus = "setup" | "running" | "finished";

export interface GameRow {
  id: string;
  facilitator_id: string;
  name: string;
  status: GameStatus;
  weeks: number;
  order_delay: number;
  shipping_delay: number;
  holding_cost: number;
  backlog_cost: number;
  initial_inventory: number;
  initial_pipeline: number;
  /** Seconds a player has to order each week before the computer orders for them. 0 = no limit. */
  turn_seconds: number;
  /** A team starts this many seconds after its first player joins (or as soon as all four have). 0 = only when all four join. */
  join_seconds: number;
}

export interface TeamRow {
  id: string;
  game_id: string;
  team_number: number;
  name: string;
  current_week: number;
  /** When the team's current week began (the order timer starts here). */
  week_started_at: string | null;
  /** When the first student joined this team. */
  first_joined_at: string | null;
  /** When the team started playing. Null while it waits for players. */
  started_at: string | null;
}

export type TeamPatch = Partial<Pick<TeamRow, "first_joined_at" | "started_at" | "week_started_at">>;

export interface PlayerRow {
  id: string;
  game_id: string;
  team_id: string;
  role: Role;
  join_code: string;
  user_id: string | null;
  display_name: string | null;
}

export interface NewGame {
  game: Omit<GameRow, "id" | "status">;
  demand: number[];
  teams: { team_number: number; name: string; state: TeamState; seats: { role: Role; join_code: string }[] }[];
}

/**
 * Everything the server needs from the database. The real implementation talks to Supabase;
 * tests use an in-memory one.
 */
export interface GameStore {
  createGame(input: NewGame): Promise<string>;
  getGame(gameId: string): Promise<GameRow | null>;
  getDemand(gameId: string): Promise<number[]>;
  setGameStatus(gameId: string, status: GameStatus): Promise<void>;
  listTeams(gameId: string): Promise<TeamRow[]>;
  getTeam(teamId: string): Promise<TeamRow | null>;
  getTeamState(teamId: string): Promise<TeamState>;
  /** The seat this user most recently joined, if any. */
  getSeatForUser(userId: string): Promise<PlayerRow | null>;
  listSeats(teamId: string): Promise<PlayerRow[]>;
  /** Gives the seat with this join code to the user, unless someone else already has it. */
  claimSeat(joinCode: string, userId: string, displayName: string): Promise<PlayerRow | "not_found" | "taken">;
  updateTeam(teamId: string, patch: TeamPatch): Promise<void>;
  upsertOrder(teamId: string, role: Role, week: number, quantity: number): Promise<void>;
  listOrders(teamId: string, week: number): Promise<{ role: Role; quantity: number }[]>;
  /** Inserts one week's records. Returns false if that week was already recorded (another request won the race). */
  insertWeekRecords(gameId: string, teamId: string, records: WeekRecord[]): Promise<boolean>;
  saveTeamProgress(teamId: string, state: TeamState, currentWeek: number): Promise<void>;
}

export function settingsFromRow(game: GameRow, demand: number[]): GameSettings {
  return {
    weeks: game.weeks,
    orderDelay: game.order_delay,
    shippingDelay: game.shipping_delay,
    holdingCost: Number(game.holding_cost),
    backlogCost: Number(game.backlog_cost),
    initialInventory: game.initial_inventory,
    initialPipeline: game.initial_pipeline,
    demand,
  };
}
