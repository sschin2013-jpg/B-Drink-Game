import { ROLES, type GameSettings, type Role, type WeekRecord } from "./types";

/**
 * Rebuilds what the whole chain looked like at the end of any week, from the weekly records alone.
 * Used for the flow animation and the end-of-game replay, so no hidden state is needed.
 */

export type Node = "supplier" | Role | "customer";
/** Nodes from the start of the goods flow to the end: raw materials -> ... -> customers. */
export const FLOW_NODES: Node[] = ["supplier", "factory", "distributor", "wholesaler", "retailer", "customer"];

export interface InTransit {
  /** Stable id so an item can be animated from one week to the next. */
  id: string;
  quantity: number;
  /** Weeks until it arrives (1 = next week). */
  weeksLeft: number;
}

export interface FlowLink {
  /** The upstream end: goods leave from here, orders arrive here. */
  from: Node;
  /** The downstream end: goods arrive here, orders leave from here. */
  to: Role;
  goods: InTransit[];
  orders: InTransit[];
}

export interface ChainSnapshot {
  /** 0 = before the game starts. */
  week: number;
  stages: Record<Role, { inventory: number; backlog: number; shipped: number; ordered: number; incomingOrder: number; received: number }>;
  /** Customer demand this week (0 for week 0). */
  demand: number;
  links: FlowLink[];
}

/** records: any order, for one team; must cover weeks 1..week for all four roles. */
export function chainSnapshot(s: GameSettings, records: WeekRecord[], week: number): ChainSnapshot {
  const at = new Map(records.map((r) => [`${r.role}:${r.week}`, r]));
  const rec = (role: Role, w: number) => at.get(`${role}:${w}`);
  const orderOf = (role: Role, w: number) => (w >= 1 ? (rec(role, w)?.order ?? 0) : s.initialPipeline);
  const shippedBy = (node: Node, w: number): number => {
    if (w < 1) return s.initialPipeline;
    if (node === "supplier") {
      // The supplier ships, in full, each factory order as it arrives.
      return orderOf("factory", w - s.orderDelay);
    }
    return rec(node as Role, w)?.shipped ?? 0;
  };

  const stages = {} as ChainSnapshot["stages"];
  for (const role of ROLES) {
    const r = week >= 1 ? rec(role, week) : undefined;
    stages[role] = {
      inventory: r ? r.inventory : s.initialInventory,
      backlog: r ? r.backlog : 0,
      shipped: r?.shipped ?? 0,
      ordered: r?.order ?? 0,
      incomingOrder: r?.incomingOrder ?? 0,
      received: r?.received ?? 0,
    };
  }

  const links: FlowLink[] = [];
  for (let i = 1; i < FLOW_NODES.length - 1; i++) {
    const from = FLOW_NODES[i - 1];
    const to = FLOW_NODES[i] as Role;
    const goods: InTransit[] = [];
    for (let k = 1; k <= s.shippingDelay; k++) {
      const shippedWeek = week - s.shippingDelay + k;
      goods.push({ id: `g-${to}-${shippedWeek}`, quantity: shippedBy(from, shippedWeek), weeksLeft: k });
    }
    const orders: InTransit[] = [];
    for (let k = 1; k <= s.orderDelay; k++) {
      const placedWeek = week - s.orderDelay + k;
      orders.push({ id: `o-${to}-${placedWeek}`, quantity: orderOf(to, placedWeek), weeksLeft: k });
    }
    links.push({ from, to, goods, orders });
  }

  return { week, stages, demand: week >= 1 ? s.demand[week - 1] : 0, links };
}
