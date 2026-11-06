'use client';
// Browser Supabase client (anon key + the user's session cookie). RLS applies.
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let cached: SupabaseClient | null = null;

/** Returns null when NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are missing. */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  // Literal env access so Next inlines the public values into the bundle.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  cached ??= createBrowserClient(url, anonKey);
  return cached;
}

/** Conventional alias: like getSupabaseBrowserClient but throws when Supabase is not configured. */
export function createClient(): SupabaseClient {
  const c = getSupabaseBrowserClient();
  if (!c) throw new Error('Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY missing).');
  return c;
}
