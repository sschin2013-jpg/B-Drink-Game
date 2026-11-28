"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabase } from "@/lib/supabase/browser";

export default function JoinPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const sb = supabase();
      const { data } = await sb.auth.getSession();
      if (!data.session || !data.session.user.is_anonymous) {
        // Students play without accounts. Sign out a facilitator session on this device first.
        if (data.session) await sb.auth.signOut();
        const { error: signInError } = await sb.auth.signInAnonymously();
        if (signInError) throw signInError;
      }
      const { error: claimError } = await sb.rpc("claim_seat", { p_join_code: code, p_display_name: name });
      if (claimError) throw claimError;
      router.push("/play");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8">
      <form onSubmit={join} className="card space-y-4">
        <h1 className="text-xl font-semibold">Join a game</h1>
        <div>
          <label className="label" htmlFor="code">Join code</label>
          <input
            id="code"
            className="input font-mono uppercase tracking-wider"
            placeholder="T1-RET-7K2"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            required
            autoComplete="off"
          />
        </div>
        <div>
          <label className="label" htmlFor="name">Your name</label>
          <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn w-full" disabled={busy}>
          {busy ? "Joining…" : "Join"}
        </button>
      </form>
    </div>
  );
}
