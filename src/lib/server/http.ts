import "server-only";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { ServiceError } from "./game-service";
import { SupabaseGameStore } from "./supabase-store";

let admin: SupabaseClient | null = null;

/** Service role client. Server only: it bypasses row level security. */
export function adminClient(): SupabaseClient {
  if (!admin) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new ServiceError("The server is missing its Supabase settings.", 500);
    admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return admin;
}

export function store() {
  return new SupabaseGameStore(adminClient());
}

/** The signed-in user making this request, from the Bearer token the browser sends. */
export async function requireUser(req: Request, opts: { facilitator?: boolean } = {}): Promise<User> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new ServiceError("Please sign in.", 401);
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) throw new ServiceError("Your sign-in has expired. Please sign in again.", 401);
  if (opts.facilitator && data.user.is_anonymous) throw new ServiceError("Only a facilitator can do that.", 403);
  return data.user;
}

/** Runs a route handler and turns errors into JSON responses. */
export async function handle(fn: () => Promise<unknown>) {
  try {
    return NextResponse.json((await fn()) ?? { ok: true });
  } catch (e) {
    if (e instanceof ServiceError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    // Show database errors (e.g. "permission denied for table games") so problems can be diagnosed.
    const detail = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "";
    const code = e && typeof e === "object" && "code" in e ? ` (${String((e as { code: unknown }).code)})` : "";
    return NextResponse.json({ error: `Something went wrong on the server${detail ? `: ${detail}${code}` : "."}` }, { status: 500 });
  }
}
