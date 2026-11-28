/**
 * Core types for the Beer Game simulation.
 *
 * The chain runs from the customer (downstream) to the factory (upstream):
 *   Customer <- Retailer <- Wholesaler <- Distributor <- Factory <- Raw materials
 * Orders flow upstream (left to right above); goods flow downstream.
 */

export const ROLES = ["retailer", "wholesaler", "distributor", "factory"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  retailer: "Retailer",
  wholesaler: "Wholesaler",
  distributor: "Distributor",
  factory: "Factory",
};

/** Everything the facilitator can set for a game. */
export interface GameSettings {
  /** Number of weeks to play (e.g. 30). */
  weeks: number;
  /** Weeks for an order to reach the upstream partner (>= 1). */
  orderDelay: number;
  /** Weeks for a shipment to reach the downstream partner (>= 1). Also the factory's production time. */
  shippingDelay: number;
  /** Cost per unit of inventory held at the end of a week. */
  holdingCost: number;
  /** Cost per unit of backlog (unfilled orders) at the end of a week. */
  backlogCost: number;
  /** Units on hand at every stage before week 1. */
  initialInventory: number;
  /** Units in every order and shipping pipeline slot before week 1. */
  initialPipeline: number;
  /** End-customer demand at the retailer for week 1..weeks (index 0 = week 1). */
  demand: number[];
}

/** State of one supply chain partner between weeks. */
export interface StageState {
  inventory: number;
  backlog: number;
  /** Orders from the downstream partner still travelling to this stage. Index 0 arrives next week. */
  incomingOrders: number[];
  /** Shipments from the upstream partner still travelling to this stage. Index 0 arrives next week. */
  incomingShipments: number[];
  cumulativeCost: number;
}

/** State of one team's whole chain between weeks. Safe to store as JSON. */
export interface TeamState {
  /** The next week to be played, 1-based. Equals settings.weeks + 1 when the game is over. */
  week: number;
  /** One entry per role, in ROLES order. */
  stages: Record<Role, StageState>;
  /** Factory orders still travelling to the raw material supplier (always fills in full). */
  supplierOrders: number[];
}

/** What happened at one stage in one week. One of these is stored per player per week. */
export interface WeekRecord {
  week: number;
  role: Role;
  /** Order that arrived from downstream this week (customer demand for the retailer). */
  incomingOrder: number;
  /** Goods that arrived from upstream this week. */
  received: number;
  /** Goods shipped to the downstream partner this week. */
  shipped: number;
  /** Units on hand at the end of the week. */
  inventory: number;
  /** Unfilled orders at the end of the week. */
  backlog: number;
  /** inventory - backlog: positive is stock, negative is backlog. */
  netInventory: number;
  /** Quantity this player ordered from upstream this week. */
  order: number;
  /** Holding + backlog cost for this week. */
  weekCost: number;
  cumulativeCost: number;
}

export type Orders = Record<Role, number>;
