// Supabase configuration. Missing values are a real, typed state (`null`),
// never replaced by fake data. API routes turn it into HTTP 503.

export interface SupabasePublicEnv {
  url: string;
  anonKey: string;
}

export function getSupabasePublicEnv(): SupabasePublicEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

/** Server only. Never expose the service-role key to the browser. */
export function getSupabaseServiceKey(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
}

export function isSupabaseConfigured(): boolean {
  return getSupabasePublicEnv() !== null;
}

/**
 * Session cookie flags for every server-side Supabase client (route handlers,
 * server components, middleware). httpOnly: page scripts never see the
 * session; nothing in the browser uses the Supabase client for auth (sign-in
 * and sign-out go through /api/auth/*). SameSite=Lax; Secure in production.
 */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};
