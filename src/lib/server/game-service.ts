import {
  ROLES,
  initialTeamState,
  isGameOver,
  playWeek,
  previewWeek,
  validateSettings,
  type GameSettings,
  type Orders,
  type Role,
  type WeekPreview,
} from "@/lib/engine";
import { settingsFromRow, type GameRow, type GameStore, type PlayerRow, type TeamRow } from "./store";

export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const ROLE_CODES: Record<Role, string> = { retailer: "RET", wholesaler: "WHO", distributor: "DIS", factory: "FAC" };
// No 0/O or 1/I so codes are easy to read off a projector.
const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function makeJoinCode(teamNumber: number, role: Role, random: () => number = Math.random): string {
  const suffix = Array.from({ length: 3 }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join("");
  return `T${teamNumber}-${ROLE_CODES[role]}-${suffix}`;
}

export interface CreateGameInput {
  name: string;
  teamCount: number;
  settings: GameSettings;
  /** Seconds to order each week before the computer orders instead. 0 = no limit. Default 20. */
  turnSeconds?: number;
}

export async function createGame(store: GameStore, facilitatorId: string, input: CreateGameInput): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new ServiceError("Give the game a name.");
  if (!Number.isInteger(input.teamCount) || input.teamCount < 1 || input.teamCount > 10)
    throw new ServiceError("Number of teams must be from 1 to 10.");
  const turnSeconds = input.turnSeconds ?? 20;
  if (!Number.isInteger(turnSeconds) || turnSeconds < 0 || turnSeconds > 600)
    throw new ServiceError("Order time limit must be a whole number of seconds from 0 to 600.");
  const errors = validateSettings(input.settings);
  if (errors.length) throw new ServiceError(errors.join(" "));

  const s = input.settings;
  const state = initialTeamState(s);
  return store.createGame({
    game: {
      facilitator_id: facilitatorId,
      name,
      weeks: s.weeks,
      order_delay: s.orderDelay,
      shipping_delay: s.shippingDelay,
      holding_cost: s.holdingCost,
      backlog_cost: s.backlogCost,
      initial_inventory: s.initialInventory,
      initial_pipeline: s.initialPipeline,
      turn_seconds: turnSeconds,
    },
    demand: s.demand,
    teams: Array.from({ length: input.teamCount }, (_, i) => ({
      team_number: i + 1,
      name: `Team ${i + 1}`,
      state,
      seats: ROLES.map((role) => ({ role, join_code: makeJoinCode(i + 1, role) })),
    })),
  });
}

async function requireOwnGame(store: GameStore, facilitatorId: string, gameId: string) {
  const game = await store.getGame(gameId);
  if (!game || game.facilitator_id !== facilitatorId) throw new ServiceError("Game not found.", 404);
  return game;
}

export async function setGameStatus(store: GameStore, facilitatorId: string, gameId: string, status: "running" | "finished") {
  const game = await requireOwnGame(store, facilitatorId, gameId);
  if (status === "running" && game.status !== "setup") throw new ServiceError("This game has already started.");
  if (status === "finished" && game.status === "finished") return;
  await store.setGameStatus(gameId, status);
}

export interface MyTurn {
  seat: PlayerRow;
  game: { id: string; name: string; status: string; weeks: number; holdingCost: number; backlogCost: number; orderDelay: number; shippingDelay: number };
  team: { id: string; name: string; currentWeek: number };
  /** This week's situation, before ordering. Null when the game hasn't started or the team has finished. */
  preview: WeekPreview | null;
  /** What this player already ordered this week, if anything. */
  submittedOrder: number | null;
  /** Roles in the team that have ordered this week (not the quantities). */
  waitingFor: Role[];
  /** Order timer for this week, using the server's clock. Null when there's no limit or nothing to wait for. */
  timer: { turnSeconds: number; secondsLeft: number } | null;
  /** This player's own goods and orders still travelling after this week (weeksLeft 1 = next week). */
  inTransit: { goods: { quantity: number; weeksLeft: number }[]; orders: { quantity: number; weeksLeft: number }[] } | null;
}

export async function getMyTurn(store: GameStore, userId: string, now = Date.now()): Promise<MyTurn> {
  const seat = await store.getSeatForUser(userId);
  if (!seat) throw new ServiceError("You haven't joined a game yet.", 404);
  const [game, team] = await Promise.all([store.getGame(seat.game_id), store.getTeam(seat.team_id)]);
  if (!game || !team) throw new ServiceError("Game not found.", 404);

  const base = {
    seat,
    game: {
      id: game.id,
      name: game.name,
      status: game.status,
      weeks: game.weeks,
      holdingCost: Number(game.holding_cost),
      backlogCost: Number(game.backlog_cost),
      orderDelay: game.order_delay,
      shippingDelay: game.shipping_delay,
    },
    team: { id: team.id, name: team.name, currentWeek: team.current_week },
  };
  if (game.status !== "running" || team.current_week > game.weeks) {
    return { ...base, preview: null, submittedOrder: null, waitingFor: [], inTransit: null, timer: null };
  }
  const [demand, state, orders] = await Promise.all([
    store.getDemand(game.id),
    store.getTeamState(team.id),
    store.listOrders(team.id, team.current_week),
  ]);
  const preview = previewWeek(settingsFromRow(game, demand), state, seat.role);
  const left = secondsLeft(game, team, now);
  const mine = orders.find((o) => o.role === seat.role);
  const ordered = new Set(orders.map((o) => o.role));
  const up = ROLES[ROLES.indexOf(seat.role) + 1];
  const myOrders = up ? state.stages[up].incomingOrders : state.supplierOrders;
  // Index 0 of each pipeline arrives this week (already in the preview), so show the rest.
  const later = (xs: number[]) => xs.slice(1).map((quantity, i) => ({ quantity, weeksLeft: i + 1 }));
  return {
    ...base,
    preview,
    submittedOrder: mine ? mine.quantity : null,
    waitingFor: ROLES.filter((r) => !ordered.has(r)),
    inTransit: { goods: later(state.stages[seat.role].incomingShipments), orders: later(myOrders) },
    timer: left === null ? null : { turnSeconds: game.turn_seconds, secondsLeft: left },
  };
}

/** Records a player's order for their team's current week, and plays the week once all four are in. */
export async function submitOrder(store: GameStore, userId: string, quantity: number): Promise<{ advanced: boolean }> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 10000)
    throw new ServiceError("Order a whole number of units from 0 to 10,000.");
  const seat = await store.getSeatForUser(userId);
  if (!seat) throw new ServiceError("You haven't joined a game yet.", 404);
  const [game, team] = await Promise.all([store.getGame(seat.game_id), store.getTeam(seat.team_id)]);
  if (!game || !team) throw new ServiceError("Game not found.", 404);
  if (game.status === "setup") throw new ServiceError("The game hasn't started yet.");
  if (game.status === "finished" || team.current_week > game.weeks) throw new ServiceError("The game is over.");

  await store.upsertOrder(team.id, seat.role, team.current_week, quantity);
  return { advanced: await tryAdvance(store, game.id, team) };
}

/**
 * Facilitator action for absent or stuck players: every role in the team that hasn't ordered this
 * week orders exactly what arrived from downstream this week, then the week is played.
 */
export async function fillMissingOrders(store: GameStore, facilitatorId: string, teamId: string): Promise<{ filled: Role[] }> {
  const team = await store.getTeam(teamId);
  if (!team) throw new ServiceError("Team not found.", 404);
  const game = await requireOwnGame(store, facilitatorId, team.game_id);
  if (game.status !== "running") throw new ServiceError("The game isn't running.");
  if (team.current_week > game.weeks) throw new ServiceError("This team has finished.");
  return fillTeam(store, game, team);
}

/** Seconds left to order this week, or null if there is no limit or the team isn't playing. */
export function secondsLeft(game: GameRow, team: TeamRow, now: number): number | null {
  if (game.status !== "running" || !game.turn_seconds || !team.week_started_at || team.current_week > game.weeks) return null;
  const end = Date.parse(team.week_started_at) + game.turn_seconds * 1000;
  return Math.max(0, Math.ceil((end - now) / 1000));
}

/**
 * Called by any page in the game (a player in the team, or the facilitator) when the order timer
 * runs out. The server checks the time itself, then the computer orders for anyone who hasn't.
 */
export async function autoOrderIfExpired(store: GameStore, userId: string, teamId: string, now = Date.now()) {
  const team = await store.getTeam(teamId);
  if (!team) throw new ServiceError("Team not found.", 404);
  const game = await store.getGame(team.game_id);
  if (!game) throw new ServiceError("Game not found.", 404);
  const seat = await store.getSeatForUser(userId);
  if (game.facilitator_id !== userId && seat?.team_id !== teamId) throw new ServiceError("Team not found.", 404);
  const left = secondsLeft(game, team, now);
  if (left === null || left > 0) return { filled: [] as Role[], secondsLeft: left };
  return { ...(await fillTeam(store, game, team)), secondsLeft: 0 };
}

async function fillTeam(store: GameStore, game: GameRow, team: TeamRow): Promise<{ filled: Role[] }> {
  const [demand, state, orders] = await Promise.all([
    store.getDemand(game.id),
    store.getTeamState(team.id),
    store.listOrders(team.id, team.current_week),
  ]);
  const settings = settingsFromRow(game, demand);
  const done = new Set(orders.map((o) => o.role));
  const filled = ROLES.filter((r) => !done.has(r));
  for (const role of filled) {
    await store.upsertOrder(team.id, role, team.current_week, previewWeek(settings, state, role).incomingOrder);
  }
  await tryAdvance(store, game.id, team);
  return { filled };
}

async function tryAdvance(store: GameStore, gameId: string, team: TeamRow): Promise<boolean> {
  const week = team.current_week;
  const orders = await store.listOrders(team.id, week);
  if (orders.length < ROLES.length) return false;

  const game = await store.getGame(gameId);
  if (!game) return false;
  const [demand, state] = await Promise.all([store.getDemand(gameId), store.getTeamState(team.id)]);
  if (state.week !== week) return false; // already advanced by another request
  const settings = settingsFromRow(game, demand);
  const byRole = Object.fromEntries(orders.map((o) => [o.role, o.quantity])) as Orders;
  const result = playWeek(settings, state, byRole);

  // The primary key on (team, role, week) makes sure only one request records the week.
  const won = await store.insertWeekRecords(gameId, team.id, ROLES.map((r) => result.records[r]));
  if (!won) return false;
  await store.saveTeamProgress(team.id, result.state, result.state.week);

  if (isGameOver(settings, result.state)) {
    const teams = await store.listTeams(gameId);
    if (teams.every((t) => (t.id === team.id ? result.state.week : t.current_week) > settings.weeks)) {
      await store.setGameStatus(gameId, "finished");
    }
  }
  return true;
}
