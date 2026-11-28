import type { Role } from "@/lib/engine";

/** A week_records row as the browser reads it from Supabase. */
export interface WeekRecordRow {
  team_id: string;
  role: Role;
  week: number;
  incoming_order: number;
  received: number;
  shipped: number;
  inventory: number;
  backlog: number;
  net_inventory: number;
  order_qty: number;
  week_cost: number;
  cumulative_cost: number;
}

export const ROLE_COLORS: Record<Role, string> = {
  retailer: "#2563eb",
  wholesaler: "#16a34a",
  distributor: "#d97706",
  factory: "#dc2626",
};

/** Converts a database row to the engine's record shape. */
export function toWeekRecord(r: WeekRecordRow): import("@/lib/engine").WeekRecord {
  return {
    week: r.week,
    role: r.role,
    incomingOrder: r.incoming_order,
    received: r.received,
    shipped: r.shipped,
    inventory: r.inventory,
    backlog: r.backlog,
    netInventory: r.net_inventory,
    order: r.order_qty,
    weekCost: Number(r.week_cost),
    cumulativeCost: Number(r.cumulative_cost),
  };
}
