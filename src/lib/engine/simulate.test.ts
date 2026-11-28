import { describe, expect, it } from "vitest";
import {
  BotTeam,
  ROLES,
  defaultSettings,
  initialTeamState,
  playGame,
  playWeek,
  previewWeek,
  summariseTeam,
  validateSettings,
  type Orders,
  type TeamState,
} from "./index";

const all = (q: number): Orders => ({ retailer: q, wholesaler: q, distributor: q, factory: q });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Every unit of beer physically in the chain: on shelves plus on trucks. */
function goodsInChain(state: TeamState): number {
  return sum(ROLES.map((r) => state.stages[r].inventory + sum(state.stages[r].incomingShipments)));
}

describe("settings", () => {
  it("defaults to the classic game and is valid", () => {
    const s = defaultSettings();
    expect(s.weeks).toBe(30);
    expect(s.orderDelay).toBe(2);
    expect(s.shippingDelay).toBe(2);
    expect(s.initialInventory).toBe(12);
    expect(s.initialPipeline).toBe(4);
    expect(s.demand.slice(0, 6)).toEqual([4, 4, 4, 4, 8, 8]);
    expect(validateSettings(s)).toEqual([]);
  });

  it("rejects bad settings", () => {
    expect(validateSettings(defaultSettings({ orderDelay: 0 }))).toHaveLength(1);
    expect(validateSettings(defaultSettings({ shippingDelay: 1.5 }))).toHaveLength(1);
    expect(validateSettings(defaultSettings({ holdingCost: -1 }))).toHaveLength(1);
    expect(validateSettings(defaultSettings({ demand: [4, 4] }))).toHaveLength(1);
  });

  it("rejects negative or fractional orders", () => {
    const s = defaultSettings();
    expect(() => playWeek(s, initialTeamState(s), { ...all(4), retailer: -1 })).toThrow();
    expect(() => playWeek(s, initialTeamState(s), { ...all(4), factory: 2.5 })).toThrow();
  });
});

describe("playWeek", () => {
  it("stays in equilibrium when demand and every order are 4", () => {
    const s = defaultSettings({ demand: Array(30).fill(4) });
    const { final, records } = playGame(s, () => all(4));
    for (const r of records) {
      expect(r.inventory).toBe(12);
      expect(r.backlog).toBe(0);
      expect(r.shipped).toBe(4);
      expect(r.weekCost).toBe(6); // 12 units x $0.50
    }
    expect(final.stages.factory.cumulativeCost).toBe(180);
  });

  it("does not change the state passed in", () => {
    const s = defaultSettings();
    const before = initialTeamState(s);
    const copy = structuredClone(before);
    playWeek(s, before, all(9));
    expect(before).toEqual(copy);
  });

  it("delivers an order upstream after the order delay", () => {
    const s = defaultSettings({ orderDelay: 3, shippingDelay: 1, demand: Array(30).fill(4) });
    let state = initialTeamState(s);
    const seenByWholesaler: number[] = [];
    for (let w = 1; w <= 6; w++) {
      const res = playWeek(s, state, { ...all(4), retailer: w === 1 ? 10 : 4 });
      seenByWholesaler.push(res.records.wholesaler.incomingOrder);
      state = res.state;
    }
    // Placed in week 1, arrives in week 1 + 3 = 4.
    expect(seenByWholesaler).toEqual([4, 4, 4, 10, 4, 4]);
  });

  it("delivers a shipment downstream after the shipping delay", () => {
    const s = defaultSettings({ orderDelay: 1, shippingDelay: 3, demand: Array(30).fill(4) });
    let state = initialTeamState(s);
    // Wholesaler gets the retailer's order of 10 in week 2 and ships 10 that week.
    const received: number[] = [];
    const shippedByWholesaler: number[] = [];
    for (let w = 1; w <= 6; w++) {
      const res = playWeek(s, state, { ...all(4), retailer: w === 1 ? 10 : 4 });
      received.push(res.records.retailer.received);
      shippedByWholesaler.push(res.records.wholesaler.shipped);
      state = res.state;
    }
    expect(shippedByWholesaler).toEqual([4, 10, 4, 4, 4, 4]);
    // Shipped in week 2, arrives in week 2 + 3 = 5.
    expect(received).toEqual([4, 4, 4, 4, 10, 4]);
  });

  it("builds backlog when stock runs out, charges for it, and clears it later", () => {
    const s = defaultSettings({ demand: [20, 4, 4, 4, 4, 4], weeks: 6, backlogCost: 1, holdingCost: 0.5 });
    const res = playWeek(s, initialTeamState(s), all(4));
    const r = res.records.retailer;
    // 12 on hand + 4 arriving = 16, customer wants 20: ships 16, owes 4.
    expect(r.received).toBe(4);
    expect(r.shipped).toBe(16);
    expect(r.inventory).toBe(0);
    expect(r.backlog).toBe(4);
    expect(r.netInventory).toBe(-4);
    expect(r.weekCost).toBe(4);
    // Next week: 4 arrives, owes 4 + new 4 = 8, ships 4, backlog stays 4.
    const r2 = playWeek(s, res.state, all(4)).records.retailer;
    expect(r2.shipped).toBe(4);
    expect(r2.backlog).toBe(4);
  });

  it("the factory's orders come back as production after order delay + shipping delay", () => {
    const s = defaultSettings({ orderDelay: 2, shippingDelay: 2, demand: Array(30).fill(4) });
    const received: number[] = [];
    let state = initialTeamState(s);
    for (let w = 1; w <= 7; w++) {
      const res = playWeek(s, state, { ...all(4), factory: w === 1 ? 30 : 4 });
      received.push(res.records.factory.received);
      state = res.state;
    }
    expect(received).toEqual([4, 4, 4, 4, 30, 4, 4]);
  });

  it("conserves goods: change in the chain = production in - deliveries to customers", () => {
    const s = defaultSettings();
    const bots = new BotTeam();
    let state = initialTeamState(s);
    let last: Record<(typeof ROLES)[number], number> | undefined;
    while (state.week <= s.weeks) {
      const supplierArriving = state.supplierOrders[0];
      const before = goodsInChain(state);
      const res = playWeek(s, state, bots.decide(state, last));
      const after = goodsInChain(res.state);
      expect(after - before).toBe(supplierArriving - res.records.retailer.shipped);
      last = Object.fromEntries(ROLES.map((r) => [r, res.records[r].incomingOrder])) as typeof last;
      state = res.state;
    }
  });
});

describe("previewWeek", () => {
  it("matches exactly what playWeek then records, whatever is ordered", () => {
    const s = defaultSettings();
    const bots = new BotTeam();
    let state = initialTeamState(s);
    let last: Record<(typeof ROLES)[number], number> | undefined;
    while (state.week <= s.weeks) {
      const previews = ROLES.map((r) => previewWeek(s, state, r));
      const res = playWeek(s, state, bots.decide(state, last));
      for (const p of previews) {
        const rec = res.records[p.role];
        expect([p.incomingOrder, p.received, p.shipped, p.inventory, p.backlog]).toEqual([
          rec.incomingOrder, rec.received, rec.shipped, rec.inventory, rec.backlog,
        ]);
      }
      last = Object.fromEntries(ROLES.map((r) => [r, res.records[r].incomingOrder])) as typeof last;
      state = res.state;
    }
  });
});

describe("bullwhip effect with typical-human bots", () => {
  const s = defaultSettings();
  const bots = new BotTeam();
  const { records } = playGame(s, (state, last) => bots.decide(state, last));
  const summary = summariseTeam(records, s.demand);

  it("records 30 weeks for each of the 4 roles", () => {
    expect(records).toHaveLength(120);
  });

  it("amplifies order swings at every step upstream", () => {
    const ratios = ROLES.map((r) => summary.roles[r].bullwhipRatio);
    expect(ratios[0]).toBeGreaterThan(1);
    for (let i = 1; i < ratios.length; i++) expect(ratios[i]).toBeGreaterThan(ratios[i - 1]);
  });

  it("the factory places the largest orders", () => {
    const maxOrders = ROLES.map((r) => summary.roles[r].maxOrder);
    expect(Math.max(...maxOrders)).toBe(summary.roles.factory.maxOrder);
  });

  it("team cost is the sum of role costs", () => {
    expect(summary.totalCost).toBeCloseTo(sum(ROLES.map((r) => summary.roles[r].totalCost)));
  });
});
