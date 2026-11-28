/**
 * Plays a 30-week game with four simulated "typical human" players and prints the results.
 * Run with: npm run simulate
 */
import { BotTeam, ROLES, ROLE_LABELS, defaultSettings, playGame, summariseTeam } from "../src/lib/engine";

const settings = defaultSettings();
const bots = new BotTeam();
const { records } = playGame(settings, (state, last) => bots.decide(state, last));

const pad = (v: string | number, n = 6) => String(v).padStart(n);
const cell = (w: number, r: string, key: "order" | "netInventory") =>
  pad(records.find((x) => x.week === w && x.role === r)![key], 8);

console.log(
  `Order delay ${settings.orderDelay} wk, shipping delay ${settings.shippingDelay} wk, ` +
    `holding $${settings.holdingCost}, backlog $${settings.backlogCost}\n`,
);
console.log("Orders placed / net inventory (+ stock, - backlog) each week:");
console.log(pad("week", 5) + pad("cust") + ROLES.map((r) => pad(ROLE_LABELS[r].slice(0, 6), 8)).join("") + "   |" + ROLES.map((r) => pad(ROLE_LABELS[r].slice(0, 6), 8)).join(""));
for (let w = 1; w <= settings.weeks; w++) {
  console.log(
    pad(w, 5) + pad(settings.demand[w - 1]) +
      ROLES.map((r) => cell(w, r, "order")).join("") + "   |" +
      ROLES.map((r) => cell(w, r, "netInventory")).join(""),
  );
}

const summary = summariseTeam(records, settings.demand);
console.log("\nRole          total cost   bullwhip ratio   max order   max backlog");
for (const r of ROLES) {
  const s = summary.roles[r];
  console.log(
    `${ROLE_LABELS[r].padEnd(12)}${pad("$" + s.totalCost.toFixed(1), 12)}` +
      `${pad(s.bullwhipRatio.toFixed(1), 17)}${pad(s.maxOrder, 12)}${pad(s.maxBacklog, 14)}`,
  );
}
console.log(`Team total cost: $${summary.totalCost.toFixed(1)}`);
