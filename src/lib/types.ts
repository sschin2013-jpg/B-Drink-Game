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
