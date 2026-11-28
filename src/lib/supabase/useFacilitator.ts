"use client";

import type { User } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { supabase } from "./browser";

/** The signed-in facilitator (a non-anonymous user), or null. `ready` is false until the session is known. */
export function useFacilitator() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sb = supabase();
    sb.auth.getSession().then(({ data }) => {
      setUser(data.session && !data.session.user.is_anonymous ? data.session.user : null);
      setReady(true);
    });
    const { data } = sb.auth.onAuthStateChange((_event, session) => {
      setUser(session && !session.user.is_anonymous ? session.user : null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return { user, ready };
}
