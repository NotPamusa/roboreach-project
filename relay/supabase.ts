/**
 * relay/supabase.ts
 *
 * The relay's own Supabase client. The Next.js helpers in lib/supabase/ use
 * @supabase/ssr and next/headers, which only work inside the Next runtime,
 * so the relay (a plain ts-node process) needs this small standalone module.
 *
 * Uses the service role key because the relay must read tokens and write the
 * presence columns (online, last_alive, locked, locked_at) regardless of RLS.
 * Those columns are documented in the schema as written exclusively by the
 * relay server.
 *
 * Only findRovByToken is awaited on the hot path (during registration).
 * The status updates are fire and forget with error logging, so a slow
 * database never blocks message forwarding.
 */

import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';

// Load .env here as well as in index.ts. Imports are hoisted, so this module
// body runs before index.ts gets a chance to call dotenv.config() itself.
// Calling it twice is harmless (dotenv never overrides existing values).
dotenv.config();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Fail fast at startup: a relay that cannot validate tokens or mirror
// presence is misconfigured, and PM2 will surface the crash immediately.
if (!supabaseUrl || !serviceRoleKey) {
  console.error(
    '[relay] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. ' +
      'Check the .env file at the project root.'
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false },
});

/**
 * Look up a ROV by its 16-character API token.
 * Returns the ROV's id, or null when no row matches (invalid token).
 * Throws on database errors so the caller can answer with 'server_error'
 * instead of wrongly telling the client its token is invalid.
 */
export async function findRovByToken(
  token: string
): Promise<{ id: string } | null> {
  const { data, error } = await supabase
    .from('rovs')
    .select('id')
    .eq('token', token)
    .maybeSingle();

  if (error) {
    throw new Error(`Supabase token lookup failed: ${error.message}`);
  }
  return data;
}

/**
 * Mirror the ROV's relay connection state into the database, so pages like
 * my-rovs can show whether the sub is powered on. Also refreshes last_alive.
 * Fire and forget: errors are logged, never thrown.
 */
export function setRovOnline(rovId: string, online: boolean): void {
  supabase
    .from('rovs')
    .update({ online, last_alive: new Date().toISOString() })
    .eq('id', rovId)
    .then(({ error }) => {
      if (error) {
        console.error(`[relay] Failed to set online=${online} for ROV ${rovId}: ${error.message}`);
      }
    });
}

/**
 * Mirror the pilot lock into the database. The relay's in-memory arbitration
 * is the source of truth; these columns just reflect it for the web UI.
 * Fire and forget: errors are logged, never thrown.
 */
export function setRovLock(rovId: string, locked: boolean): void {
  supabase
    .from('rovs')
    .update({ locked, locked_at: locked ? new Date().toISOString() : null })
    .eq('id', rovId)
    .then(({ error }) => {
      if (error) {
        console.error(`[relay] Failed to set locked=${locked} for ROV ${rovId}: ${error.message}`);
      }
    });
}

/**
 * Startup sweep: clear every stale online/locked flag left behind by a
 * previous relay crash. With a single relay process, nothing can truly be
 * online or locked at the moment the relay boots.
 */
export function resetPresenceFlags(): void {
  supabase
    .from('rovs')
    .update({ online: false, locked: false, locked_at: null })
    .or('online.eq.true,locked.eq.true')
    .then(({ error }) => {
      if (error) {
        console.error(`[relay] Failed to reset presence flags at startup: ${error.message}`);
      } else {
        console.log('[relay] Cleared stale online/locked flags from previous runs.');
      }
    });
}
