// Cookie-bound Supabase client for Server Components, Route Handlers and
// Server Actions. Every query runs as the signed-in user (or anon) under RLS.
import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getSupabasePublicEnv, SESSION_COOKIE_OPTIONS } from './env';

export { isSupabaseConfigured } from './env';

/** Returns null when Supabase env vars are missing. */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  const env = getSupabasePublicEnv();
  if (!env) return null;
  const cookieStore = await cookies();
  return createServerClient(env.url, env.anonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: cookies are read-only there.
          // src/middleware.ts refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

export class SupabaseNotConfiguredError extends Error {
  readonly code = 'SUPABASE_NOT_CONFIGURED';
  constructor() {
    super('Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY missing).');
    this.name = 'SupabaseNotConfiguredError';
  }
}

/** Conventional alias: like createSupabaseServerClient but throws SupabaseNotConfiguredError instead of returning null. */
export async function createClient(): Promise<SupabaseClient> {
  const c = await createSupabaseServerClient();
  if (!c) throw new SupabaseNotConfiguredError();
  return c;
}
