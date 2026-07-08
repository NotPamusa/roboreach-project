/**
 * lib/supabase/queries.ts
 *
 * Request-scoped, deduplicated Supabase lookups shared by layouts and pages.
 *
 * Problem this solves: the navbar (rendered by the (app) and (shared)
 * layouts) and most pages each need the current user and their profile row
 * (username, role). Before this file existed, every one of them made its own
 * auth.getUser() round trip and its own profiles query, so a single
 * navigation could hit Supabase 2-3 times for the exact same data.
 *
 * React's cache() memoizes each helper for the duration of one server
 * render pass (one request). The first caller pays for the network round
 * trip, and every other caller in the same request gets the same promise.
 * Nothing is cached across requests, so data is always fresh per navigation
 * and RLS still applies exactly as before.
 */

import { cache } from "react";
import { createClient } from "./server";

/** The profile columns every consumer of this module needs. */
export interface CachedProfile {
  username: string;
  role: string;
}

/**
 * One Supabase server client per request. Creating a client is cheap, but
 * sharing one keeps the cookie handling consistent across all helpers.
 */
export const getServerClient = cache(createClient);

/**
 * The authenticated user for this request, or null when signed out.
 * auth.getUser() validates the JWT against Supabase Auth over the network,
 * which is exactly the kind of repeated round trip worth deduplicating.
 */
export const getCachedUser = cache(async () => {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

/**
 * The current user's profile row (username + role), or null when signed out
 * or when no profile row exists (e.g. anonymous guests).
 */
export const getCachedProfile = cache(async (): Promise<CachedProfile | null> => {
  const user = await getCachedUser();
  if (!user) return null;

  const supabase = await getServerClient();
  const { data } = await supabase
    .from("profiles")
    .select("username, role")
    .eq("user_id", user.id)
    .single();

  return data;
});
