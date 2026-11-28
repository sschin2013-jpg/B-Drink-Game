import {
  ROLES,
  type GameSettings,
  type Orders,
  type Role,
  type StageState,
  type TeamState,
  type WeekRecord,
} from "./types";

/** The classic MIT Beer Game defaults. */
export function defaultSettings(overrides: Partial<GameSettings> = {}): GameSettings {
  const weeks = overrides.weeks ?? 30;
  return {
    weeks,
    orderDelay: 2,
    shippingDelay: 2,
    holdingCost: 0.5,
    backlogCost: 1,
    initialInventory: 12,
    initialPipeline: 4,
    demand: classicDemand(weeks),
    ...overrides,
  };
}

/** 4 units a week for the first 4 weeks, then a step up to 8 for the rest of the game. */
export function classicDemand(weeks: number, before = 4, after = 8, stepWeek = 5): number[] {
  return Array.from({ length: weeks }, (_, i) => (i + 1 < stepWeek ? before : after));
}

/** Returns a list of problems with the settings, empty if they are valid. */
export function validateSettings(s: GameSettings): string[] {
  const errors: string[] = [];
  const isWhole = (n: number) => Number.isInteger(n);
  if (!isWhole(s.weeks) || s.weeks < 1 || s.weeks > 100) errors.push("Weeks must be a whole number from 1 to 100.");
  if (!isWhole(s.orderDelay) || s.orderDelay < 1 || s.orderDelay > 10)
    errors.push("Order delay must be a whole number of weeks from 1 to 10.");
  if (!isWhole(s.shippingDelay) || s.shippingDelay < 1 || s.shippingDelay > 10)
    errors.push("Shipping delay must be a whole number of weeks from 1 to 10.");
  if (!(s.holdingCost >= 0)) errors.push("Holding cost cannot be negative.");
  if (!(s.backlogCost >= 0)) errors.push("Backlog cost cannot be negative.");
  if (!isWhole(s.initialInventory) || s.initialInventory < 0) errors.push("Starting inventory must be a whole number, 0 or more.");
  if (!isWhole(s.initialPipeline) || s.initialPipeline < 0) errors.push("Starting pipeline must be a whole number, 0 or more.");
  if (s.demand.length !== s.weeks) errors.push(`Demand must have one value per week (${s.weeks}), got ${s.demand.length}.`);
  if (s.demand.some((d) => !isWhole(d) || d < 0)) errors.push("Every weekly demand must be a whole number, 0 or more.");
  return errors;
}

/** The state of a team's chain before week 1. */
export function initialTeamState(s: GameSettings): TeamState {
  const stage = (): StageState => ({
    inventory: s.initialInventory,
    backlog: 0,
    incomingOrders: Array(s.orderDelay).fill(s.initialPipeline),
    incomingShipments: Array(s.shippingDelay).fill(s.initialPipeline),
    cumulativeCost: 0,
  });
  return {
    week: 1,
    stages: { retailer: stage(), wholesaler: stage(), distributor: stage(), factory: stage() },
    supplierOrders: Array(s.orderDelay).fill(s.initialPipeline),
  };
}

export function isGameOver(s: GameSettings, state: TeamState): boolean {
  return state.week > s.weeks;
}

function upstreamOf(role: Role): Role | null {
  const i = ROLES.indexOf(role);
  return i < ROLES.length - 1 ? ROLES[i + 1] : null;
}

function downstreamOf(role: Role): Role | null {
  const i = ROLES.indexOf(role);
  return i > 0 ? ROLES[i - 1] : null;
}

/**
 * Plays one week for a team. Pure: the input state is not changed.
 *
 * Every stage acts at the same time from the start-of-week state:
 *  1. Receive the shipment arriving from upstream (adds to inventory).
 *  2. Receive the order arriving from downstream (the retailer gets end-customer demand).
 *  3. Ship as much as possible of (incoming order + backlog). What can't be shipped becomes backlog.
 *  4. Place the player's order upstream. It arrives after `orderDelay` weeks.
 *  Shipments arrive downstream after `shippingDelay` weeks. The factory's orders go to an
 *  unlimited raw material supplier, which ships them back after `shippingDelay` weeks.
 *  5. Pay holding cost on end-of-week inventory and backlog cost on end-of-week backlog.
 */
export function playWeek(
  s: GameSettings,
  state: TeamState,
  orders: Orders,
): { state: TeamState; records: Record<Role, WeekRecord> } {
  if (isGameOver(s, state)) throw new Error("The game is already over.");
  for (const role of ROLES) {
    const q = orders[role];
    if (!Number.isInteger(q) || q < 0) throw new Error(`${role} order must be a whole number, 0 or more (got ${q}).`);
  }

  const week = state.week;
  const next: TeamState = structuredClone(state);
  next.week = week + 1;

  // Pop everything arriving this week before anyone acts, so all stages act simultaneously.
  const arrivingShipment = {} as Record<Role, number>;
  const arrivingOrder = {} as Record<Role, number>;
  for (const role of ROLES) {
    const st = next.stages[role];
    arrivingShipment[role] = st.incomingShipments.shift() ?? 0;
    arrivingOrder[role] = role === "retailer" ? s.demand[week - 1] : (st.incomingOrders.shift() ?? 0);
  }
  const supplierFills = next.supplierOrders.shift() ?? 0;

  const records = {} as Record<Role, WeekRecord>;
  for (const role of ROLES) {
    const st = next.stages[role];
    st.inventory += arrivingShipment[role];
    const owed = arrivingOrder[role] + st.backlog;
    const shipped = Math.min(st.inventory, owed);
    st.inventory -= shipped;
    st.backlog = owed - shipped;

    // Goods go downstream; the retailer's go to the end customer and leave the system.
    const down = downstreamOf(role);
    if (down) next.stages[down].incomingShipments.push(shipped);

    // The order goes upstream; the factory's goes to the raw material supplier.
    const up = upstreamOf(role);
    if (up) next.stages[up].incomingOrders.push(orders[role]);
    else next.supplierOrders.push(orders[role]);

    const weekCost = st.inventory * s.holdingCost + st.backlog * s.backlogCost;
    st.cumulativeCost += weekCost;

    records[role] = {
      week,
      role,
      incomingOrder: arrivingOrder[role],
      received: arrivingShipment[role],
      shipped,
      inventory: st.inventory,
      backlog: st.backlog,
      netInventory: st.inventory - st.backlog,
      order: orders[role],
      weekCost,
      cumulativeCost: st.cumulativeCost,
    };
  }

  // The supplier always ships the full amount the factory ordered.
  next.stages.factory.incomingShipments.push(supplierFills);

  return { state: next, records };
}

/** What a player sees at the start of a week, before deciding their order. */
export interface WeekPreview {
  week: number;
  role: Role;
  /** Order arriving from downstream this week (customer demand for the retailer). */
  incomingOrder: number;
  /** Goods arriving from upstream this week. */
  received: number;
  /** Goods that will be shipped downstream this week. */
  shipped: number;
  inventory: number;
  backlog: number;
  /** Units ordered but not yet received, before this week's order. */
  onOrder: number;
}

/**
 * Shows one player what happens this week before they order. Shipping and stock this week
 * don't depend on this week's orders, so this matches what playWeek will record exactly.
 */
export function previewWeek(s: GameSettings, state: TeamState, role: Role): WeekPreview {
  if (isGameOver(s, state)) throw new Error("The game is already over.");
  const st = state.stages[role];
  const received = st.incomingShipments[0] ?? 0;
  const incomingOrder = role === "retailer" ? s.demand[state.week - 1] : (st.incomingOrders[0] ?? 0);
  const inventory = st.inventory + received;
  const owed = incomingOrder + st.backlog;
  const shipped = Math.min(inventory, owed);
  return {
    week: state.week,
    role,
    incomingOrder,
    received,
    shipped,
    inventory: inventory - shipped,
    backlog: owed - shipped,
    onOrder: supplyLine(state, role) - received,
  };
}

/**
 * Units a stage has ordered but not yet received: orders still travelling upstream,
 * backlog the upstream partner owes it, and goods travelling to it.
 */
export function supplyLine(state: TeamState, role: Role): number {
  const up = upstreamOf(role);
  const ordersInTransit = up ? sum(state.stages[up].incomingOrders) : sum(state.supplierOrders);
  const upstreamBacklog = up ? state.stages[up].backlog : 0;
  return ordersInTransit + upstreamBacklog + sum(state.stages[role].incomingShipments);
}

/** Plays a whole game with a decision function. Handy for tests, dry runs and bots. */
export function playGame(
  s: GameSettings,
  decide: (state: TeamState, lastIncoming: Record<Role, number> | undefined) => Orders,
): { final: TeamState; records: WeekRecord[] } {
  let state = initialTeamState(s);
  let lastIncoming: Record<Role, number> | undefined;
  const records: WeekRecord[] = [];
  while (!isGameOver(s, state)) {
    const result = playWeek(s, state, decide(state, lastIncoming));
    state = result.state;
    records.push(...ROLES.map((r) => result.records[r]));
    lastIncoming = Object.fromEntries(ROLES.map((r) => [r, result.records[r].incomingOrder])) as Record<Role, number>;
  }
  return { final: state, records };
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
