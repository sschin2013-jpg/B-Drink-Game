import { supplyLine } from "./simulate";
import { ROLES, type Orders, type Role, type TeamState } from "./types";

/**
 * A simulated player that orders the way people typically do in the Beer Game
 * (Sterman 1989, "anchoring and adjustment"): forecast demand by smoothing what arrived,
 * then correct for the gap between desired and actual stock, while under-counting
 * what is already on order. Used to test the game and to fill empty seats in a dry run.
 */
export interface BotParams {
  /** Weight on the latest incoming order when updating the forecast (0..1). */
  theta: number;
  /** Fraction of the stock gap corrected each week. */
  alpha: number;
  /** How much of the supply line the player counts (1 = all, 0 = ignores it). */
  beta: number;
  /** Target for net inventory + counted supply line. */
  desiredStock: number;
}

export const TYPICAL_HUMAN: BotParams = { theta: 0.36, alpha: 0.26, beta: 0.34, desiredStock: 17 };

export class BotTeam {
  private forecast: Record<Role, number>;

  constructor(
    private params: BotParams = TYPICAL_HUMAN,
    initialForecast = 4,
  ) {
    this.forecast = { retailer: initialForecast, wholesaler: initialForecast, distributor: initialForecast, factory: initialForecast };
  }

  /**
   * Decide this week's orders. `lastIncoming` is the order each stage received last week
   * (what a player would have seen on their screen); pass undefined for week 1.
   */
  decide(state: TeamState, lastIncoming?: Record<Role, number>): Orders {
    const { theta, alpha, beta, desiredStock } = this.params;
    const orders = {} as Orders;
    for (const role of ROLES) {
      if (lastIncoming) this.forecast[role] = theta * lastIncoming[role] + (1 - theta) * this.forecast[role];
      const st = state.stages[role];
      const net = st.inventory - st.backlog;
      const gap = desiredStock - net - beta * supplyLine(state, role);
      orders[role] = Math.max(0, Math.round(this.forecast[role] + alpha * gap));
    }
    return orders;
  }
}
