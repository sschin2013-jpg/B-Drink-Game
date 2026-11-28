import { describe, expect, it } from "vitest";
import { BotTeam, ROLES, chainSnapshot, defaultSettings, initialTeamState, playWeek, type Role, type TeamState, type WeekRecord } from "./index";

describe("chainSnapshot", () => {
  for (const [od, sd] of [[2, 2], [1, 3], [3, 1]]) {
    it(`matches the engine's real state every week (order delay ${od}, shipping delay ${sd})`, () => {
      const s = defaultSettings({ orderDelay: od, shippingDelay: sd });
      const bots = new BotTeam();
      let state: TeamState = initialTeamState(s);
      const records: WeekRecord[] = [];
      let last: Record<Role, number> | undefined;
      const check = (w: number) => {
        const snap = chainSnapshot(s, records, w);
        for (const link of snap.links) {
          const st = state.stages[link.to];
          expect(link.goods.map((g) => g.quantity), `goods to ${link.to} week ${w}`).toEqual(st.incomingShipments);
          const upstreamOrders = link.from === "supplier" ? state.supplierOrders : state.stages[link.from as Role].incomingOrders;
          expect(link.orders.map((o) => o.quantity), `orders from ${link.to} week ${w}`).toEqual(upstreamOrders);
        }
        for (const r of ROLES) {
          expect(snap.stages[r].inventory).toBe(state.stages[r].inventory);
          expect(snap.stages[r].backlog).toBe(state.stages[r].backlog);
        }
      };
      check(0);
      while (state.week <= s.weeks) {
        const res = playWeek(s, state, bots.decide(state, last));
        records.push(...ROLES.map((r) => res.records[r]));
        last = Object.fromEntries(ROLES.map((r) => [r, res.records[r].incomingOrder])) as Record<Role, number>;
        state = res.state;
        check(state.week - 1);
      }
    });
  }

  it("gives each item a stable id as it moves one slot per week", () => {
    const s = defaultSettings();
    const a = chainSnapshot(s, [], 0).links[0].goods;
    expect(a.map((g) => g.weeksLeft)).toEqual([1, 2]);
    expect(a[1].id).toBe("g-factory-0");
  });
});
