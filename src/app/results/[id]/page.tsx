"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChainFlow } from "@/components/ChainFlow";
import { LineChartCard } from "@/components/LineChartCard";
import { StatusBadge } from "@/components/StatusBadge";
import { ROLES, ROLE_LABELS, summariseTeam, type Role, type TeamSummary, type WeekRecord } from "@/lib/engine";
import { settingsFromRow, type GameRow, type TeamRow } from "@/lib/server/store";
import { supabase } from "@/lib/supabase/browser";
import { ROLE_COLORS, toWeekRecord, type WeekRecordRow } from "@/lib/types";

export default function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [game, setGame] = useState<GameRow | null>(null);
  const [demand, setDemand] = useState<number[] | null>(null);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [rows, setRows] = useState<WeekRecordRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = supabase();
    const [g, d, t, r] = await Promise.all([
      sb.from("games").select("*").eq("id", id).maybeSingle(),
      sb.from("game_demand").select("demand").eq("game_id", id).maybeSingle(),
      sb.from("teams").select("*").eq("game_id", id).order("team_number"),
      sb.from("week_records").select("*").eq("game_id", id).order("week"),
    ]);
    if (!g.data) {
      setError("This game wasn't found, or you aren't part of it.");
      return;
    }
    setGame(g.data as GameRow);
    setDemand((d.data?.demand as number[]) ?? null);
    setTeams((t.data as TeamRow[]) ?? []);
    setRows((r.data as WeekRecordRow[]) ?? []);
  }, [id]);

  useEffect(() => {
    const team = new URLSearchParams(window.location.search).get("team");
    if (team) setTeamId(team);
    load();
    const channel = supabase()
      .channel(`results-${id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "week_records", filter: `game_id=eq.${id}` }, load)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "games", filter: `id=eq.${id}` }, load)
      .subscribe();
    return () => {
      supabase().removeChannel(channel);
    };
  }, [id, load]);

  const byTeam = useMemo(() => {
    const m = new Map<string, WeekRecord[]>();
    for (const r of rows) {
      if (!m.has(r.team_id)) m.set(r.team_id, []);
      m.get(r.team_id)!.push(toWeekRecord(r));
    }
    return m;
  }, [rows]);

  const summaries = useMemo(() => {
    const m = new Map<string, TeamSummary>();
    if (!demand) return m;
    for (const t of teams) m.set(t.id, summariseTeam(byTeam.get(t.id) ?? [], demand));
    return m;
  }, [teams, byTeam, demand]);

  if (error) return <p className="error">{error}</p>;
  if (!game) return <p className="text-slate-500">Loading…</p>;
  if (!demand) {
    // Students can only read demand (and everyone's data) once the game is finished.
    return (
      <div className="card mx-auto max-w-lg text-center">
        <p>The full results open when the facilitator ends the game.</p>
        <Link href="/play" className="btn mt-4">Back to my game</Link>
      </div>
    );
  }

  const settings = settingsFromRow(game, demand);
  const selected = teams.find((t) => t.id === teamId) ?? teams[0];
  const playedTeams = teams.filter((t) => (byTeam.get(t.id)?.length ?? 0) > 0);

  // Average across teams that have played: the main lesson of the debrief.
  const avg = ROLES.map((role) => {
    const list = playedTeams.map((t) => summaries.get(t.id)!.roles[role]);
    const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    return {
      role,
      label: ROLE_LABELS[role],
      cost: Math.round(mean(list.map((x) => x.totalCost))),
      bullwhip: Math.round(mean(list.map((x) => (Number.isFinite(x.bullwhipRatio) ? x.bullwhipRatio : 0))) * 10) / 10,
    };
  });

  return (
    <div className="space-y-8">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">{game.name}: results</h1>
          <StatusBadge status={game.status} />
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {game.weeks} weeks · order delay {game.order_delay} wk · shipping delay {game.shipping_delay} wk · holding $
          {Number(game.holding_cost)}/unit/week · backlog ${Number(game.backlog_cost)}/unit/week
        </p>
        <p className="mt-1 text-sm text-slate-600">
          Customer demand was: <span className="font-mono">{demand.join(", ")}</span>
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Total cost by team</h2>
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2">Team</th>
                {ROLES.map((r) => (
                  <th key={r} className="px-4 py-2 text-right" style={{ color: ROLE_COLORS[r] }}>{ROLE_LABELS[r]}</th>
                ))}
                <th className="px-4 py-2 text-right">Team total</th>
              </tr>
            </thead>
            <tbody>
              {[...teams]
                .sort((a, b) => (summaries.get(a.id)?.totalCost ?? 0) - (summaries.get(b.id)?.totalCost ?? 0))
                .map((t) => {
                  const s = summaries.get(t.id)!;
                  const worst = Math.max(...ROLES.map((r) => s.roles[r].totalCost));
                  return (
                    <tr key={t.id} className="border-t border-slate-100">
                      <td className="px-4 py-2 font-medium">
                        <button className="underline-offset-2 hover:underline" onClick={() => setTeamId(t.id)}>{t.name}</button>
                      </td>
                      {ROLES.map((r) => (
                        <td key={r} className={`px-4 py-2 text-right tabular-nums ${s.roles[r].totalCost === worst && worst > 0 ? "font-bold text-red-600" : ""}`}>
                          ${s.roles[r].totalCost.toFixed(0)}
                        </td>
                      ))}
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">${s.totalCost.toFixed(0)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">Lowest total cost first. The most expensive role in each team is in red.</p>
      </section>

      {playedTeams.length > 0 && (
        <section className="grid gap-4 md:grid-cols-2">
          <RoleBars
            title="Average cost per role"
            subtitle={`Across ${playedTeams.length} team${playedTeams.length > 1 ? "s" : ""}`}
            data={avg.map((a) => ({ role: a.role, label: a.label, value: a.cost }))}
            prefix="$"
          />
          <RoleBars
            title="Bullwhip ratio per role"
            subtitle="How much more orders swing than customer demand (variance ratio). Higher = more amplification."
            data={avg.map((a) => ({ role: a.role, label: a.label, value: a.bullwhip }))}
            suffix="×"
          />
        </section>
      )}

      {selected && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-lg font-semibold">Team detail</h2>
            {teams.map((t) => (
              <button
                key={t.id}
                onClick={() => setTeamId(t.id)}
                className={`rounded-full px-3 py-1 text-sm ${t.id === selected.id ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300"}`}
              >
                {t.name}
              </button>
            ))}
          </div>
          <TeamDetail key={selected.id} records={byTeam.get(selected.id) ?? []} settings={settings} summary={summaries.get(selected.id)!} />
        </section>
      )}
    </div>
  );
}

function RoleBars({
  title,
  subtitle,
  data,
  prefix = "",
  suffix = "",
}: {
  title: string;
  subtitle: string;
  data: { role: Role; label: string; value: number }[];
  prefix?: string;
  suffix?: string;
}) {
  return (
    <div className="card">
      <div className="font-semibold">{title}</div>
      <div className="mb-2 text-xs text-slate-500">{subtitle}</div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 20, right: 10, bottom: 0, left: -10 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" fontSize={12} />
            <YAxis fontSize={12} />
            <Tooltip formatter={(v) => `${prefix}${v}${suffix}`} />
            <Bar dataKey="value" radius={[4, 4, 0, 0]} label={{ position: "top", fontSize: 12, formatter: (v: unknown) => `${prefix}${v}${suffix}` }}>
              {data.map((d) => (
                <Cell key={d.role} fill={ROLE_COLORS[d.role]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function TeamDetail({ records, settings, summary }: { records: WeekRecord[]; settings: ReturnType<typeof settingsFromRow>; summary: TeamSummary }) {
  const weeksPlayed = records.reduce((m, r) => Math.max(m, r.week), 0);
  const [week, setWeek] = useState(weeksPlayed);
  const [playing, setPlaying] = useState(false);

  // Follow along live while the game is running, unless someone is scrubbing.
  useEffect(() => {
    if (!playing) setWeek(weeksPlayed);
  }, [weeksPlayed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setWeek((w) => {
        if (w >= weeksPlayed) {
          setPlaying(false);
          return w;
        }
        return w + 1;
      });
    }, 1100);
    return () => clearInterval(timer);
  }, [playing, weeksPlayed]);

  const chart = Array.from({ length: weeksPlayed }, (_, i) => {
    const w = i + 1;
    const row: Record<string, number> = { week: w, demand: settings.demand[i] };
    for (const r of records.filter((x) => x.week === w)) {
      row[`${r.role}_order`] = r.order;
      row[`${r.role}_net`] = r.netInventory;
      row[`${r.role}_shipped`] = r.shipped;
      row[`${r.role}_cost`] = r.cumulativeCost;
    }
    return row;
  });
  const series = (suffix: string) => ROLES.map((r) => ({ key: `${r}_${suffix}`, label: ROLE_LABELS[r], color: ROLE_COLORS[r] }));

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="font-semibold">Supply chain flow · end of week {week}</div>
          <div className="flex items-center gap-3">
            <button
              className="btn-secondary px-3 py-1 text-sm"
              disabled={weeksPlayed === 0}
              onClick={() => {
                if (!playing && week >= weeksPlayed) setWeek(0);
                setPlaying(!playing);
              }}
            >
              {playing ? "Pause" : week >= weeksPlayed ? "Replay from start" : "Play"}
            </button>
            <input
              type="range"
              min={0}
              max={weeksPlayed}
              value={week}
              onChange={(e) => {
                setPlaying(false);
                setWeek(Number(e.target.value));
              }}
              className="w-40 sm:w-64"
              aria-label="Week"
            />
          </div>
        </div>
        <ChainFlow settings={settings} records={records} week={week} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <LineChartCard
          title="Orders placed"
          subtitle="The bullwhip: each stage's orders swing more than the one below it"
          data={chart}
          weeks={settings.weeks}
          series={[{ key: "demand", label: "Customer demand", color: "#0f172a" }, ...series("order")]}
        />
        <LineChartCard title="Inventory (+) / backlog (−)" data={chart} weeks={settings.weeks} zeroLine series={series("net")} />
        <LineChartCard title="Shipments to customer" data={chart} weeks={settings.weeks} series={series("shipped")} />
        <LineChartCard title="Cost so far" data={chart} weeks={settings.weeks} series={series("cost")} />
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-2">Role</th>
              <th className="px-4 py-2 text-right">Total cost</th>
              <th className="px-4 py-2 text-right">Bullwhip ratio</th>
              <th className="px-4 py-2 text-right">Largest order</th>
              <th className="px-4 py-2 text-right">Largest backlog</th>
              <th className="px-4 py-2 text-right">Largest stock</th>
            </tr>
          </thead>
          <tbody>
            {ROLES.map((r) => {
              const s = summary.roles[r];
              return (
                <tr key={r} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium" style={{ color: ROLE_COLORS[r] }}>{ROLE_LABELS[r]}</td>
                  <td className="px-4 py-2 text-right tabular-nums">${s.totalCost.toFixed(2)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{Number.isFinite(s.bullwhipRatio) ? `${s.bullwhipRatio.toFixed(1)}×` : "–"}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{s.maxOrder}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{s.maxBacklog}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{s.maxInventory}</td>
                </tr>
              );
            })}
            <tr className="border-t border-slate-200 font-semibold">
              <td className="px-4 py-2">Team</td>
              <td className="px-4 py-2 text-right tabular-nums">${summary.totalCost.toFixed(2)}</td>
              <td colSpan={4} />
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
