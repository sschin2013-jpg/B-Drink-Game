"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/engine";
import type { GameRow, PlayerRow, TeamRow } from "@/lib/server/store";
import { api, supabase } from "@/lib/supabase/browser";
import { useFacilitator } from "@/lib/supabase/useFacilitator";
import { ROLE_COLORS } from "@/lib/types";

interface OrderRow {
  team_id: string;
  role: Role;
  week: number;
}
interface CostRow {
  team_id: string;
  role: Role;
  week: number;
  cumulative_cost: number;
}

export default function GamePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user, ready } = useFacilitator();
  const [game, setGame] = useState<GameRow | null>(null);
  const [demand, setDemand] = useState<number[]>([]);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [costs, setCosts] = useState<CostRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = supabase();
    const [g, d, t, p, c] = await Promise.all([
      sb.from("games").select("*").eq("id", id).maybeSingle(),
      sb.from("game_demand").select("demand").eq("game_id", id).maybeSingle(),
      sb.from("teams").select("*").eq("game_id", id).order("team_number"),
      sb.from("players").select("*").eq("game_id", id),
      sb.from("week_records").select("team_id, role, week, cumulative_cost").eq("game_id", id),
    ]);
    if (g.error || !g.data) {
      setError("Game not found, or it belongs to another facilitator.");
      return;
    }
    setGame(g.data as GameRow);
    setDemand((d.data?.demand as number[]) ?? []);
    const teamRows = (t.data as TeamRow[]) ?? [];
    setTeams(teamRows);
    setPlayers((p.data as PlayerRow[]) ?? []);
    setCosts((c.data as CostRow[]) ?? []);
    if (teamRows.length) {
      const o = await sb.from("orders").select("team_id, role, week").in("team_id", teamRows.map((x) => x.id));
      setOrders((o.data as OrderRow[]) ?? []);
    }
  }, [id]);

  useEffect(() => {
    if (!user) return;
    load();
    const channel = supabase()
      .channel(`facilitator-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "games", filter: `id=eq.${id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `game_id=eq.${id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `game_id=eq.${id}` }, load)
      .subscribe();
    // Players claiming seats aren't broadcast, so also refresh every 10s.
    const timer = setInterval(load, 10000);
    return () => {
      clearInterval(timer);
      supabase().removeChannel(channel);
    };
  }, [user, id, load]);

  // When a team's order time is up, ask the server (which checks the time itself) to order for
  // anyone who hasn't. Students' pages do this too; this covers teams where nobody has the game
  // open. Teams with no students are played by the computer, one week every ~3 seconds.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const teamSecsLeft = useCallback(
    (t: TeamRow, now: number) =>
      game && game.status === "running" && game.turn_seconds && t.started_at && t.week_started_at && t.current_week <= game.weeks
        ? Math.max(0, Math.ceil((Date.parse(t.week_started_at) + game.turn_seconds * 1000 - now) / 1000))
        : null,
    [game],
  );
  const hasStudents = useCallback((t: TeamRow) => players.some((p) => p.team_id === t.id && p.user_id), [players]);
  useEffect(() => {
    if (!game || game.status === "finished") return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now % 3000 >= 1000) return; // ask at most every ~3 seconds per team
      for (const t of teams) {
        const computerOnly = game.status === "running" && t.started_at && t.current_week <= game.weeks && !hasStudents(t);
        if (computerOnly || teamSecsLeft(t, now - 1500) === 0) {
          api(`/api/teams/${t.id}/tick`, { method: "POST" }).catch(() => {});
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [game, teams, teamSecsLeft, hasStudents]);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  if (!ready) return <p className="text-slate-500">Loading…</p>;
  if (!user)
    return (
      <p>
        Please <Link href="/facilitator" className="underline">sign in</Link> first.
      </p>
    );
  if (!game) return <p className="text-slate-500">{error ?? "Loading…"}</p>;

  const joined = players.filter((p) => p.user_id).length;
  const teamCost = (teamId: string) =>
    ROLES.reduce((sum, r) => {
      const mine = costs.filter((c) => c.team_id === teamId && c.role === r);
      return sum + (mine.length ? Number(mine.reduce((a, b) => (b.week > a.week ? b : a)).cumulative_cost) : 0);
    }, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/facilitator" className="no-print text-sm text-slate-500 hover:underline">← All games</Link>
          <h1 className="text-2xl font-bold">{game.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <StatusBadge status={game.status} />
            <span>
              {game.weeks} weeks · order delay {game.order_delay} wk · shipping delay {game.shipping_delay} wk · holding $
              {Number(game.holding_cost)} · backlog ${Number(game.backlog_cost)} ·{" "}
              {game.turn_seconds ? `computer orders after ${game.turn_seconds}s` : "no order time limit"} ·{" "}
              teams start when all 4 join or when you press START · {joined}/{players.length} students joined
            </span>
          </div>
        </div>
        <div className="no-print flex gap-2">
          <Link className="btn-secondary" href={`/results/${id}`}>Live flow &amp; results</Link>
          <button className="btn-secondary" onClick={() => window.print()}>Print join codes</button>
          {game.status !== "finished" && teams.some((t) => !t.started_at) && (
            <button
              className="btn"
              disabled={!!busy}
              title="Starts every team that hasn't started, even with nobody joined. The computer plays every empty role."
              onClick={() => run("start", () => api(`/api/games/${id}/status`, { method: "POST", body: { status: "running" } }))}
            >
              START all teams
            </button>
          )}
          {game.status === "running" && (
            <button
              className="btn-secondary"
              disabled={!!busy}
              onClick={() => {
                if (window.confirm("End the game for every team now? Students will see the results."))
                  run("end", () => api(`/api/games/${id}/status`, { method: "POST", body: { status: "finished" } }));
              }}
            >
              End game
            </button>
          )}
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {teams.map((team) => {
          const done = team.current_week > game.weeks;
          const orderedNow = new Set(orders.filter((o) => o.team_id === team.id && o.week === team.current_week).map((o) => o.role));
          return (
            <div key={team.id} className="card break-inside-avoid">
              <div className="mb-3 flex items-center justify-between">
                <div className="text-lg font-semibold">{team.name}</div>
                <div className="text-sm text-slate-600">
                  {!team.started_at
                    ? `Waiting · ${players.filter((p) => p.team_id === team.id && p.user_id).length}/4 joined`
                    : done
                      ? "Finished"
                      : `Week ${team.current_week} of ${game.weeks}`}
                  {teamSecsLeft(team, nowMs) !== null ? ` · ⏱ ${teamSecsLeft(team, nowMs)}s` : ""} · cost ${teamCost(team.id).toFixed(2)} ·{" "}
                  <Link className="no-print underline" href={`/results/${id}?team=${team.id}`}>flow</Link>
                </div>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500">
                    <th className="pb-1">Role</th>
                    <th className="pb-1">Join code</th>
                    <th className="pb-1">Student</th>
                    <th className="no-print pb-1 text-right">This week</th>
                  </tr>
                </thead>
                <tbody>
                  {ROLES.map((role) => {
                    const seat = players.find((p) => p.team_id === team.id && p.role === role);
                    return (
                      <tr key={role} className="border-t border-slate-100">
                        <td className="py-1.5 font-medium" style={{ color: ROLE_COLORS[role] }}>{ROLE_LABELS[role]}</td>
                        <td className="py-1.5 font-mono">{seat?.join_code}</td>
                        <td className="py-1.5">{seat?.user_id ? seat.display_name || "Joined" : <span className="text-slate-400">{team.started_at ? "Computer" : "Not joined"}</span>}</td>
                        <td className="no-print py-1.5 text-right">
                          {game.status !== "running" || done ? "" : orderedNow.has(role) ? "✓ ordered" : <span className="text-slate-400">waiting</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!team.started_at && game.status !== "finished" && (
                <button
                  className="no-print btn mt-3 px-3 py-1 text-sm"
                  disabled={!!busy}
                  title="Start this team now. The computer plays every role nobody has joined."
                  onClick={() => run(`start-${team.id}`, () => api(`/api/teams/${team.id}/start`, { method: "POST" }))}
                >
                  START {team.name}
                </button>
              )}
              {game.status === "running" && team.started_at && !done && (
                <button
                  className="no-print mt-3 text-xs text-slate-600 underline disabled:opacity-50"
                  disabled={!!busy}
                  title="Orders for anyone who hasn't ordered: they order exactly what their customer ordered this week"
                  onClick={() => run(`fill-${team.id}`, () => api(`/api/teams/${team.id}/fill`, { method: "POST" }))}
                >
                  Fill missing orders and move to the next week
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="no-print card text-sm">
        <div className="font-semibold">Customer demand (only you can see this)</div>
        <div className="mt-1 font-mono text-slate-600">{demand.join(", ")}</div>
      </div>
    </div>
  );
}
