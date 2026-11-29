import { describe, expect, it } from "vitest";
import { ROLES, defaultSettings, type Role } from "@/lib/engine";
import { autoOrderIfExpired, createGame, fillMissingOrders, getMyTurn, joinGame, makeJoinCode, setGameStatus, startTeamNow, submitOrder } from "./game-service";
import { MemoryGameStore } from "./memory-store";

const FAC = "facilitator-1";

async function setup(teamCount = 2, weeks = 3) {
  const store = new MemoryGameStore();
  const gameId = await createGame(store, FAC, { name: "Class A", teamCount, settings: defaultSettings({ weeks }) });
  // Seat one student per role in team 1.
  const users = {} as Record<Role, string>;
  for (const p of store.players.filter((p) => p.join_code.startsWith("T1-"))) {
    users[p.role] = `user-${p.role}`;
    store.claim(p.join_code, users[p.role]);
  }
  const team1 = [...store.teams.values()].find((t) => t.team_number === 1)!;
  return { store, gameId, users, team1 };
}

describe("join codes", () => {
  it("look like T3-RET-7K2 and avoid confusing characters", () => {
    const code = makeJoinCode(3, "retailer");
    expect(code).toMatch(/^T3-RET-[2-9A-HJ-NP-Z]{3}$/);
  });
});

describe("createGame", () => {
  it("creates teams with four seats each and unique codes", async () => {
    const { store } = await setup(5);
    expect(store.teams.size).toBe(5);
    expect(store.players).toHaveLength(20);
    expect(new Set(store.players.map((p) => p.join_code)).size).toBe(20);
  });

  it("rejects invalid settings", async () => {
    const store = new MemoryGameStore();
    await expect(createGame(store, FAC, { name: "x", teamCount: 1, settings: defaultSettings({ orderDelay: 0 }) })).rejects.toThrow(/Order delay/);
    await expect(createGame(store, FAC, { name: " ", teamCount: 1, settings: defaultSettings() })).rejects.toThrow(/name/);
  });
});

describe("playing", () => {
  it("won't take orders before the game starts", async () => {
    const { store, users } = await setup();
    await expect(submitOrder(store, users.retailer, 4)).rejects.toThrow(/hasn't started/);
  });

  it("only the owner can start the game", async () => {
    const { store, gameId } = await setup();
    await expect(setGameStatus(store, "someone-else", gameId, "running")).rejects.toThrow(/not found/);
  });

  it("shows each player their own week, and advances once all four have ordered", async () => {
    const { store, gameId, users, team1 } = await setup();
    await setGameStatus(store, FAC, gameId, "running");

    const turn = await getMyTurn(store, users.retailer);
    expect(turn.seat.role).toBe("retailer");
    expect(turn.preview).toMatchObject({ week: 1, incomingOrder: 4, received: 4, shipped: 4, inventory: 12, backlog: 0 });
    expect(turn.inTransit).toEqual({ goods: [{ quantity: 4, weeksLeft: 1 }], orders: [{ quantity: 4, weeksLeft: 1 }] });

    for (const role of ROLES.slice(0, 3)) {
      expect(await submitOrder(store, users[role], 5)).toEqual({ advanced: false });
    }
    // Changing your mind before the week ends just replaces the order.
    expect(await submitOrder(store, users.retailer, 6)).toEqual({ advanced: false });
    const waiting = await getMyTurn(store, users.retailer);
    expect(waiting.submittedOrder).toBe(6);
    expect(waiting.waitingFor).toEqual(["factory"]);

    expect(await submitOrder(store, users.factory, 7)).toEqual({ advanced: true });
    expect(store.teams.get(team1.id)!.current_week).toBe(2);
    const week1 = store.records.filter((r) => r.week === 1);
    expect(week1.map((r) => [r.role, r.order])).toEqual([["retailer", 6], ["wholesaler", 5], ["distributor", 5], ["factory", 7]]);
    const week2 = await getMyTurn(store, users.retailer);
    expect(week2.preview?.week).toBe(2);
    // The retailer's week-1 order of 6 is still on its way to the wholesaler (2-week order delay).
    expect(week2.inTransit?.orders).toEqual([{ quantity: 6, weeksLeft: 1 }]);
  });

  it("records a week only once even if the last two orders race", async () => {
    const { store, gameId, users } = await setup();
    await setGameStatus(store, FAC, gameId, "running");
    await submitOrder(store, users.retailer, 4);
    await submitOrder(store, users.wholesaler, 4);
    await Promise.all([submitOrder(store, users.distributor, 4), submitOrder(store, users.factory, 4)]);
    expect(store.records.filter((r) => r.week === 1)).toHaveLength(4);
  });

  it("facilitator can fill orders for absent players, and the game finishes when every team is done", async () => {
    const { store, gameId } = await setup(2, 3);
    await setGameStatus(store, FAC, gameId, "running");
    // START started both teams, including team 2 that nobody joined.
    const [team1, team2] = [...store.teams.values()];
    for (let w = 0; w < 3; w++) await fillMissingOrders(store, FAC, team1.id);
    expect(store.games.get(gameId)!.status).toBe("running"); // team 2 still playing
    for (let w = 0; w < 3; w++) await fillMissingOrders(store, FAC, team2.id);
    expect([team1.current_week, team2.current_week]).toEqual([4, 4]);
    expect(store.games.get(gameId)!.status).toBe("finished");
    expect(store.records).toHaveLength(2 * 3 * 4);
  });

  it("rejects bad quantities and players without a seat", async () => {
    const { store, gameId, users } = await setup();
    await setGameStatus(store, FAC, gameId, "running");
    await expect(submitOrder(store, users.retailer, -1)).rejects.toThrow(/whole number/);
    await expect(submitOrder(store, users.retailer, 2.5)).rejects.toThrow(/whole number/);
    await expect(submitOrder(store, "stranger", 4)).rejects.toThrow(/joined/);
  });
});

describe("order timer", () => {
  async function running(turnSeconds: number) {
    const store = new MemoryGameStore();
    let clock = Date.parse("2026-12-01T09:00:00Z");
    store.now = () => clock;
    const gameId = await createGame(store, FAC, { name: "Timed", teamCount: 1, settings: defaultSettings({ weeks: 3 }), turnSeconds });
    const team = [...store.teams.values()][0];
    // Two students; the distributor and factory seats are empty, so the computer plays them.
    for (const [role, user] of [["retailer", "student"], ["wholesaler", "student2"]]) {
      store.claim(store.players.find((p) => p.team_id === team.id && p.role === role)!.join_code, user);
    }
    await setGameStatus(store, FAC, gameId, "running", clock);
    return { store, team, advance: (s: number) => (clock += s * 1000), now: () => clock };
  }

  it("counts down from the game's limit", async () => {
    const { store, advance, now } = await running(20);
    expect((await getMyTurn(store, "student", now())).timer).toEqual({ turnSeconds: 20, secondsLeft: 20 });
    advance(7.5);
    expect((await getMyTurn(store, "student", now())).timer?.secondsLeft).toBe(13);
  });

  it("does nothing before time is up, then orders for everyone who hasn't", async () => {
    const { store, team, advance, now } = await running(20);
    await submitOrder(store, "student", 9);
    advance(19);
    expect(await autoOrderIfExpired(store, "student", team.id, now())).toEqual({ filled: [], secondsLeft: 1 });
    expect(store.teams.get(team.id)!.current_week).toBe(1);

    advance(1);
    const res = await autoOrderIfExpired(store, "student", team.id, now());
    expect(res.filled).toEqual(["wholesaler"]);
    expect(store.teams.get(team.id)!.current_week).toBe(2);
    // The student's own order is kept; the computer ordered what each customer ordered (4).
    expect(store.records.filter((r) => r.week === 1).map((r) => r.order)).toEqual([9, 4, 4, 4]);
    // The clock restarts for the new week.
    expect((await getMyTurn(store, "student", now())).timer?.secondsLeft).toBe(20);
  });

  it("is off when the limit is 0", async () => {
    const { store, team, advance, now } = await running(0);
    advance(3600);
    expect((await getMyTurn(store, "student", now())).timer).toBeNull();
    expect(await autoOrderIfExpired(store, "student", team.id, now())).toEqual({ filled: [], secondsLeft: null });
  });

  it("only players in the team or the facilitator can trigger it", async () => {
    const { store, team, advance, now } = await running(20);
    advance(30);
    await expect(autoOrderIfExpired(store, "stranger", team.id, now())).rejects.toThrow(/not found/);
    expect((await autoOrderIfExpired(store, FAC, team.id, now())).filled).toHaveLength(4);
  });

  it("rejects a bad limit", async () => {
    await expect(createGame(new MemoryGameStore(), FAC, { name: "x", teamCount: 1, settings: defaultSettings(), turnSeconds: -5 })).rejects.toThrow(/time limit/);
  });
});

describe("starting teams", () => {
  async function waiting() {
    const store = new MemoryGameStore();
    let clock = Date.parse("2026-12-01T09:00:00Z");
    store.now = () => clock;
    const gameId = await createGame(store, FAC, { name: "Auto", teamCount: 2, settings: defaultSettings({ weeks: 3 }) });
    const [team1, team2] = [...store.teams.values()];
    const code = (team: typeof team1, role: Role) => store.players.find((p) => p.team_id === team.id && p.role === role)!.join_code;
    return { store, gameId, team1, team2, code, advance: (s: number) => (clock += s * 1000), now: () => clock };
  }

  it("starts a team by itself as soon as all four have joined", async () => {
    const { store, gameId, team1, team2, code, now } = await waiting();
    for (const role of ROLES.slice(0, 3)) await joinGame(store, `u-${role}`, code(team1, role), role, now());
    expect(store.teams.get(team1.id)!.started_at).toBeNull();
    expect(store.games.get(gameId)!.status).toBe("setup");

    await joinGame(store, "u-factory", code(team1, "factory"), "Fay", now());
    expect(store.teams.get(team1.id)!.started_at).not.toBeNull();
    expect(store.games.get(gameId)!.status).toBe("running");
    expect(store.teams.get(team2.id)!.started_at).toBeNull();
    expect((await getMyTurn(store, "u-retailer", now())).preview?.week).toBe(1);
  });

  it("waits, however long, until all four join or the facilitator presses START", async () => {
    const { store, team1, code, advance, now } = await waiting();
    await joinGame(store, "ana", code(team1, "wholesaler"), "Ana", now());
    advance(3600);
    const turn = await getMyTurn(store, "ana", now());
    expect(turn.team).toMatchObject({ started: false, joined: 1 });
    expect(turn.preview).toBeNull();
    await expect(submitOrder(store, "ana", 5)).rejects.toThrow(/hasn't started/);
    expect(await autoOrderIfExpired(store, "ana", team1.id, now())).toEqual({ filled: [], secondsLeft: null });

    await expect(startTeamNow(store, "ana", team1.id, now())).rejects.toThrow(/not found/); // students can't
    await startTeamNow(store, FAC, team1.id, now());
    expect((await getMyTurn(store, "ana", now())).team.started).toBe(true);

    // Ana orders; the three computer seats order what their customers ordered and the week is played.
    expect(await submitOrder(store, "ana", 9)).toEqual({ advanced: true });
    expect(store.records.filter((r) => r.week === 1).map((r) => [r.role, r.order])).toEqual([
      ["retailer", 4], ["wholesaler", 9], ["distributor", 4], ["factory", 4],
    ]);
  });

  it("START works with nobody joined: the computer plays the whole team, a week per tick", async () => {
    const { store, gameId, team1, team2, now } = await waiting();
    await setGameStatus(store, FAC, gameId, "running", now());
    expect(store.teams.get(team1.id)!.started_at).not.toBeNull();
    expect(store.teams.get(team2.id)!.started_at).not.toBeNull();
    for (let w = 1; w <= 3; w++) {
      expect((await autoOrderIfExpired(store, FAC, team1.id, now())).filled).toHaveLength(4);
      expect(store.teams.get(team1.id)!.current_week).toBe(w + 1);
    }
    expect(store.games.get(gameId)!.status).toBe("running"); // team 2 hasn't played yet
  });

  it("a student can join an empty seat after the team has started", async () => {
    const { store, team1, code, now } = await waiting();
    await joinGame(store, "ana", code(team1, "retailer"), "Ana", now());
    await startTeamNow(store, FAC, team1.id, now());
    await joinGame(store, "ben", code(team1, "factory"), "Ben", now());
    expect((await getMyTurn(store, "ben", now())).seat.role).toBe("factory");
    // Now Ben is human, so Ana's order alone doesn't end the week.
    expect(await submitOrder(store, "ana", 4)).toEqual({ advanced: false });
    expect(await submitOrder(store, "ben", 6)).toEqual({ advanced: true });
  });

  it("rejects unknown and taken codes", async () => {
    const { store, team1, code, now } = await waiting();
    await expect(joinGame(store, "ana", "T9-XXX-ZZZ", "Ana", now())).rejects.toThrow(/doesn't exist/);
    await joinGame(store, "ana", code(team1, "retailer").toLowerCase(), "Ana", now());
    await expect(joinGame(store, "ben", code(team1, "retailer"), "Ben", now())).rejects.toThrow(/already joined/);
  });
});
