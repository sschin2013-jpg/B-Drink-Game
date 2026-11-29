"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LineChartCard } from "@/components/LineChartCard";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/engine";
import type { MyTurn } from "@/lib/server/game-service";
import { api, supabase } from "@/lib/supabase/browser";
import { ROLE_COLORS, type WeekRecordRow } from "@/lib/types";

function neighbours(role: Role) {
  const i = ROLES.indexOf(role);
  return {
    supplier: i < ROLES.length - 1 ? ROLE_LABELS[ROLES[i + 1]] : "Raw material supplier",
    customer: i > 0 ? ROLE_LABELS[ROLES[i - 1]] : "End customers",
  };
}

export default function PlayPage() {
  const [turn, setTurn] = useState<MyTurn | null>(null);
  const [records, setRecords] = useState<WeekRecordRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notJoined, setNotJoined] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [sending, setSending] = useState(false);
  // Order timer: deadline on this device's clock, from the server's "seconds left".
  const [deadline, setDeadline] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const ticking = useRef(false);

  const load = useCallback(async () => {
    try {
      const { data } = await supabase().auth.getSession();
      if (!data.session) {
        setNotJoined(true);
        return;
      }
      const t = await api<MyTurn>("/api/turn");
      setTurn(t);
      const wait = t.timer ? t.timer.secondsLeft : t.team.startsIn;
      setDeadline(wait === null || wait === undefined ? null : Date.now() + wait * 1000);
      setNotJoined(false);
      const { data: rows, error: recErr } = await supabase()
        .from("week_records")
        .select("*")
        .eq("team_id", t.seat.team_id)
        .eq("role", t.seat.role)
        .order("week");
      if (recErr) throw recErr;
      setRecords(rows as WeekRecordRow[]);
      setError(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not load the game.";
      if (/joined a game|sign in/i.test(msg)) setNotJoined(true);
      else setError(msg);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live updates: reload when the team moves to a new week, the game starts or ends, or a teammate orders.
  const teamId = turn?.team.id;
  const gameId = turn?.game.id;
  useEffect(() => {
    if (!teamId || !gameId) return;
    const channel = supabase()
      .channel(`play-${teamId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `id=eq.${teamId}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "games", filter: `id=eq.${gameId}` }, load)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "week_records", filter: `team_id=eq.${teamId}` }, load)
      .subscribe();
    // Also poll every 10s while waiting, in case a realtime message is missed.
    const timer = setInterval(load, 10000);
    return () => {
      clearInterval(timer);
      supabase().removeChannel(channel);
    };
  }, [teamId, gameId, load]);

  // Count down every second; when time is up, ask the server to order for anyone who hasn't.
  useEffect(() => {
    if (deadline === null) return;
    const timer = setInterval(async () => {
      const now = Date.now();
      setNowMs(now);
      if (now >= deadline && !ticking.current && teamId) {
        ticking.current = true;
        try {
          const res = await api<{ secondsLeft: number | null; startsIn?: number | null; started?: boolean }>(
            `/api/teams/${teamId}/tick`,
            { method: "POST" },
          );
          if (res.started) await load();
          else if (res.startsIn) setDeadline(Date.now() + res.startsIn * 1000);
          else if (res.secondsLeft) setDeadline(Date.now() + res.secondsLeft * 1000);
          else await load();
        } catch {
          // Try again on the next tick.
        } finally {
          setTimeout(() => (ticking.current = false), 2000);
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline, teamId, load]);
  const secsLeft = deadline === null ? null : Math.max(0, Math.ceil((deadline - nowMs) / 1000));

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      await api("/api/turn", { method: "POST", body: { quantity: Number(quantity) } });
      setQuantity("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the order.");
    } finally {
      setSending(false);
    }
  }

  if (notJoined) {
    return (
      <div className="card mx-auto max-w-md text-center">
        <p>You haven&apos;t joined a game on this device yet.</p>
        <Link href="/join" className="btn mt-4">Join with a code</Link>
      </div>
    );
  }
  if (!turn) return <p className="text-slate-500">{error ?? "Loading…"}</p>;

  const { seat, game, team, preview } = turn;
  const role = seat.role;
  const { supplier, customer } = neighbours(role);
  const teamDone = team.currentWeek > game.weeks;
  const last = records[records.length - 1];
  const chartData = records.map((r) => ({
    week: r.week,
    order: r.order_qty,
    net: r.net_inventory,
    shipped: r.shipped,
    incoming: r.incoming_order,
  }));
  const weekCost = preview ? preview.inventory * game.holdingCost + preview.backlog * game.backlogCost : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-slate-500">
            {game.name} · {team.name}
          </div>
          <h1 className="text-2xl font-bold">
            You are the <span style={{ color: ROLE_COLORS[role] }}>{ROLE_LABELS[role]}</span>
          </h1>
          <div className="text-sm text-slate-600">
            You order from <b>{supplier}</b> and ship to <b>{customer}</b>.
          </div>
        </div>
        <div className="text-right">
          <div className="text-sm text-slate-500">Week</div>
          <div className="text-3xl font-bold tabular-nums">
            {Math.min(team.currentWeek, game.weeks)}
            <span className="text-lg text-slate-400"> / {game.weeks}</span>
          </div>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {!team.started && game.status !== "finished" && (
        <div className="card space-y-2">
          <div className="text-lg font-semibold">Waiting for your teammates…</div>
          <div className="flex items-center gap-2" aria-label={`${team.joined} of 4 joined`}>
            {ROLES.map((r, i) => (
              <span key={r} className={`h-3 w-10 rounded-full ${i < team.joined ? "bg-emerald-500" : "bg-slate-200"}`} />
            ))}
            <span className="text-sm text-slate-600">{team.joined} of 4 joined</span>
          </div>
          <p className="text-sm text-slate-600">
            The game starts as soon as everyone in {team.name} has joined
            {secsLeft !== null
              ? `, or in ${secsLeft}s. The computer will play any role nobody has joined.`
              : ", or when the facilitator starts it."}
          </p>
        </div>
      )}
      {(game.status === "finished" || teamDone) && (
        <div className="card">
          <b>Your team has finished.</b> Total cost for your role: ${Number(last?.cumulative_cost ?? 0).toFixed(2)}.{" "}
          {game.status === "finished" ? (
            <Link href={`/results/${game.id}`} className="btn mt-3 flex w-fit">See the results for every team</Link>
          ) : (
            "The results for every team open when the facilitator ends the game."
          )}
        </div>
      )}

      {preview && game.status === "running" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="card lg:col-span-2">
            <div className="mb-3 font-semibold">This week</div>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat label={`Arrived from ${supplier}`} value={preview.received} />
              <Stat label={`Order from ${customer}`} value={preview.incomingOrder} />
              <Stat label={`Shipped to ${customer}`} value={preview.shipped} />
              <Stat label="Inventory now" value={preview.inventory} tone={preview.inventory > 0 ? "good" : undefined} />
              <Stat label="Backlog now" value={preview.backlog} tone={preview.backlog > 0 ? "bad" : undefined} />
              <Stat label="Ordered, not yet arrived" value={preview.onOrder} />
            </dl>
            <div className="mt-4 text-sm text-slate-600">
              Cost this week: <b>${weekCost.toFixed(2)}</b> (inventory ${game.holdingCost}/unit, backlog ${game.backlogCost}/unit).
              Total so far: <b>${(Number(last?.cumulative_cost ?? 0) + weekCost).toFixed(2)}</b>
            </div>
          </div>

          <div className="card">
            {turn.submittedOrder === null ? (
              <form onSubmit={placeOrder} className="space-y-3">
                <div className="font-semibold">Place your order</div>
                <label className="label" htmlFor="qty">
                  How many units do you want to order from {supplier}?
                </label>
                <input
                  id="qty"
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  inputMode="numeric"
                  className="input text-2xl tabular-nums"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                  autoFocus
                />
                <p className="text-xs text-slate-500">
                  Your order reaches {supplier} in {game.orderDelay} week{game.orderDelay > 1 ? "s" : ""}, and shipping
                  takes {game.shippingDelay} more.
                </p>
                <button className="btn w-full" disabled={sending || quantity === ""}>
                  {sending ? "Sending…" : "Send order"}
                </button>
                {secsLeft !== null && (
                  <p className={`text-sm ${secsLeft <= 5 ? "font-semibold text-red-600" : "text-slate-600"}`}>
                    ⏱ {secsLeft}s left. After that the computer orders {preview.incomingOrder} for you (what your customer ordered).
                  </p>
                )}
              </form>
            ) : (
              <div className="space-y-2">
                <div className="font-semibold">Order sent: {turn.submittedOrder} units</div>
                <p className="text-sm text-slate-600">
                  Waiting for {turn.waitingFor.map((r) => ROLE_LABELS[r]).join(", ") || "the week to finish"}…
                </p>
                <p className="text-xs text-slate-500">
                  The next week starts as soon as everyone in your team has ordered
                  {secsLeft !== null ? `, or in ${secsLeft}s when the computer orders for anyone who hasn't` : ""}.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {preview && game.status === "running" && turn.inTransit && (
        <Pipeline supplier={supplier} role={role} inTransit={turn.inTransit} />
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <LineChartCard
          title="Your orders"
          subtitle="What you ordered vs. what your customer ordered from you"
          data={chartData}
          weeks={game.weeks}
          series={[
            { key: "order", label: "You ordered", color: ROLE_COLORS[role] },
            { key: "incoming", label: "Customer ordered", color: "#94a3b8" },
          ]}
        />
        <LineChartCard
          title="Inventory (+) / backlog (−)"
          subtitle="End of each week"
          data={chartData}
          weeks={game.weeks}
          zeroLine
          series={[{ key: "net", label: "Net inventory", color: ROLE_COLORS[role] }]}
        />
        <LineChartCard
          title={`Shipments to ${customer}`}
          data={chartData}
          weeks={game.weeks}
          series={[{ key: "shipped", label: "Shipped", color: ROLE_COLORS[role] }]}
        />
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "good" | "bad" }) {
  const color = tone === "bad" ? "text-red-600" : tone === "good" ? "text-emerald-700" : "text-slate-900";
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`text-2xl font-semibold tabular-nums ${color}`}>{value}</dd>
    </div>
  );
}

function Pipeline({ supplier, role, inTransit }: { supplier: string; role: Role; inTransit: NonNullable<MyTurn["inTransit"]> }) {
  const when = (k: number) => (k === 1 ? "next week" : `in ${k} weeks`);
  return (
    <div className="card">
      <div className="mb-3 font-semibold">Your pipeline</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-2 text-sm text-slate-600">← Your orders on their way to {supplier}</div>
          <div className="flex flex-wrap gap-2">
            {inTransit.orders.length === 0 && <span className="text-sm text-slate-400">None besides this week&apos;s order</span>}
            {inTransit.orders.map((o) => (
              <span key={o.weeksLeft} className="rounded border border-slate-400 bg-white px-3 py-1 text-sm">
                <b className="tabular-nums">{o.quantity}</b> <span className="text-slate-500">arrives {when(o.weeksLeft)}</span>
              </span>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 text-sm text-slate-600">Goods on their way to you →</div>
          <div className="flex flex-wrap gap-2">
            {inTransit.goods.length === 0 && <span className="text-sm text-slate-400">Nothing shipped yet beyond this week</span>}
            {inTransit.goods.map((g) => (
              <span key={g.weeksLeft} className="rounded bg-amber-400 px-3 py-1 text-sm text-amber-950">
                <b className="tabular-nums">{g.quantity}</b> arrives {when(g.weeksLeft)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        What {supplier} ships you this week isn&apos;t shown until it&apos;s on the road. {role === "factory" ? "Raw materials always arrive in full." : ""}
      </p>
    </div>
  );
}
