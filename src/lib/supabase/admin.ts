// Service-role Supabase client. SERVER ONLY: bypasses RLS, so every caller
// must have done its own authorization check first (src/server/auth.ts).
import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabasePublicEnv, getSupabaseServiceKey } from './env';

let cached: SupabaseClient | null = null;

/** Returns null when the URL or SUPABASE_SERVICE_ROLE_KEY is missing. */
export function getSupabaseAdminClient(): SupabaseClient | null {
  const env = getSupabasePublicEnv();
  const key = getSupabaseServiceKey();
  if (!env || !key) return null;
  cached ??= createClient(env.url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return cached;
}
