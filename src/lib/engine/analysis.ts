import { ROLES, type Role, type WeekRecord } from "./types";

export interface RoleSummary {
  role: Role;
  totalCost: number;
  /** Variance of this stage's orders divided by variance of end-customer demand. Above 1 means amplification. */
  bullwhipRatio: number;
  maxOrder: number;
  maxBacklog: number;
  maxInventory: number;
}

export interface TeamSummary {
  totalCost: number;
  roles: Record<Role, RoleSummary>;
}

export function variance(xs: number[]): number {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length;
}

/** Summarise a team's game from its week records (any order, all four roles). */
export function summariseTeam(records: WeekRecord[], demand: number[]): TeamSummary {
  const demandVar = variance(demand.slice(0, weeksPlayed(records)));
  const roles = {} as Record<Role, RoleSummary>;
  let totalCost = 0;
  for (const role of ROLES) {
    const mine = records.filter((r) => r.role === role).sort((a, b) => a.week - b.week);
    const cost = mine.length ? mine[mine.length - 1].cumulativeCost : 0;
    const orders = mine.map((r) => r.order);
    totalCost += cost;
    roles[role] = {
      role,
      totalCost: cost,
      bullwhipRatio: demandVar === 0 ? NaN : variance(orders) / demandVar,
      maxOrder: Math.max(0, ...orders),
      maxBacklog: Math.max(0, ...mine.map((r) => r.backlog)),
      maxInventory: Math.max(0, ...mine.map((r) => r.inventory)),
    };
  }
  return { totalCost, roles };
}

function weeksPlayed(records: WeekRecord[]): number {
  return records.reduce((m, r) => Math.max(m, r.week), 0);
}
