"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { classicDemand } from "@/lib/engine";
import { api, supabase } from "@/lib/supabase/browser";
import { useFacilitator } from "@/lib/supabase/useFacilitator";
import { StatusBadge } from "@/components/StatusBadge";

interface GameListRow {
  id: string;
  name: string;
  status: string;
  created_at: string;
}

export default function FacilitatorPage() {
  const { user, ready } = useFacilitator();
  if (!ready) return <p className="text-slate-500">Loading…</p>;
  if (!user) return <SignIn />;
  return <Dashboard email={user.email ?? ""} />;
}

function SignIn() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    const sb = supabase();
    const { data: current } = await sb.auth.getSession();
    if (current.session?.user.is_anonymous) await sb.auth.signOut();
    const { data, error: err } =
      mode === "in"
        ? await sb.auth.signInWithPassword({ email, password })
        : await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/facilitator` } });
    if (err) setError(err.message);
    else if (mode === "up" && !data.session) setMsg("Check your email to confirm your account, then sign in.");
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-md py-8">
      <form onSubmit={submit} className="card space-y-4">
        <h1 className="text-xl font-semibold">{mode === "in" ? "Facilitator sign in" : "Create a facilitator account"}</h1>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="pw">Password</label>
          <input id="pw" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
        </div>
        {error && <p className="error">{error}</p>}
        {msg && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</p>}
        <button className="btn w-full" disabled={busy}>
          {mode === "in" ? "Sign in" : "Create account"}
        </button>
        <button type="button" className="w-full text-sm text-slate-600 underline" onClick={() => setMode(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "First time? Create an account" : "Already have an account? Sign in"}
        </button>
      </form>
    </div>
  );
}

function Dashboard({ email }: { email: string }) {
  const [games, setGames] = useState<GameListRow[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase().from("games").select("id, name, status, created_at").order("created_at", { ascending: false });
    setGames((data as GameListRow[]) ?? []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Your games</h1>
        <div className="text-sm text-slate-600">
          {email} ·{" "}
          <button className="underline" onClick={() => supabase().auth.signOut()}>
            Sign out
          </button>
        </div>
      </div>
      {games.length > 0 && (
        <div className="card divide-y divide-slate-100 p-0">
          {games.map((g) => (
            <Link key={g.id} href={`/facilitator/games/${g.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
              <span className="font-medium">{g.name}</span>
              <span className="text-sm text-slate-500">
                <StatusBadge status={g.status} /> · {new Date(g.created_at).toLocaleDateString()}
              </span>
            </Link>
          ))}
        </div>
      )}
      <CreateGame />
    </div>
  );
}

function CreateGame() {
  const router = useRouter();
  const [f, setF] = useState({
    name: "",
    teamCount: 5,
    weeks: 30,
    orderDelay: 2,
    shippingDelay: 2,
    holdingCost: 0.5,
    backlogCost: 1,
    initialInventory: 12,
    initialPipeline: 4,
    turnSeconds: 20,
    joinSeconds: 60,
    demandMode: "step" as "step" | "custom",
    before: 4,
    after: 8,
    stepWeek: 5,
    custom: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.type === "number" ? Number(e.target.value) : e.target.value });

  const demand = useMemo(() => {
    if (f.demandMode === "step") return classicDemand(f.weeks, f.before, f.after, f.stepWeek);
    return f.custom.split(/[\s,]+/).filter(Boolean).map(Number);
  }, [f]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/games", {
        method: "POST",
        body: {
          name: f.name,
          teamCount: f.teamCount,
          turnSeconds: f.turnSeconds,
          joinSeconds: f.joinSeconds,
          settings: {
            weeks: f.weeks,
            orderDelay: f.orderDelay,
            shippingDelay: f.shippingDelay,
            holdingCost: f.holdingCost,
            backlogCost: f.backlogCost,
            initialInventory: f.initialInventory,
            initialPipeline: f.initialPipeline,
            demand,
          },
        },
      });
      router.push(`/facilitator/games/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the game.");
      setBusy(false);
    }
  }

  const num = (k: keyof typeof f, label: string, step = 1) => (
    <div>
      <label className="label" htmlFor={k}>{label}</label>
      <input id={k} type="number" step={step} min={0} className="input" value={f[k] as number} onChange={set(k)} required />
    </div>
  );

  return (
    <form onSubmit={submit} className="card space-y-5">
      <h2 className="text-lg font-semibold">New game</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="name">Game name</label>
          <input id="name" className="input" placeholder="SCM101 Tuesday class" value={f.name} onChange={set("name")} required />
        </div>
        {num("teamCount", "Number of teams")}
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        {num("weeks", "Weeks")}
        {num("orderDelay", "Order delay (weeks)")}
        {num("shippingDelay", "Shipping delay (weeks)")}
        {num("turnSeconds", "Seconds to order (0 = no limit)")}
        {num("holdingCost", "Holding cost $/unit/week", 0.01)}
        {num("backlogCost", "Backlog cost $/unit/week", 0.01)}
        {num("initialInventory", "Starting inventory")}
        {num("initialPipeline", "Starting units in transit")}
        <div className="sm:col-span-2">{num("joinSeconds", "Team starts this many seconds after its first student joins (0 = wait for all 4)")}</div>
      </div>

      <div className="space-y-3">
        <div className="label">Customer demand (hidden from students until the game ends)</div>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" checked={f.demandMode === "step"} onChange={() => setF({ ...f, demandMode: "step" })} /> Step change
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={f.demandMode === "custom"} onChange={() => setF({ ...f, demandMode: "custom" })} /> Custom list
          </label>
        </div>
        {f.demandMode === "step" ? (
          <div className="grid gap-4 sm:grid-cols-3">
            {num("before", "Demand at first")}
            {num("after", "Demand after the step")}
            {num("stepWeek", "Step happens in week")}
          </div>
        ) : (
          <textarea
            className="input font-mono"
            rows={3}
            placeholder="4, 4, 4, 4, 8, 8, 8, … (one number per week)"
            value={f.custom}
            onChange={set("custom")}
          />
        )}
        <p className="text-xs text-slate-500">
          {demand.length} of {f.weeks} weeks: {demand.join(", ")}
        </p>
      </div>

      {error && <p className="error">{error}</p>}
      <button className="btn" disabled={busy}>
        {busy ? "Creating…" : "Create game and join codes"}
      </button>
    </form>
  );
}
