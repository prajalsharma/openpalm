// Request plumbing shared by the /api/auth/* routes.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { HttpError, supabaseNotConfigured } from '@/server/http';

/** Origin and host this request was made to. */
export function requestOrigin(req: Request): { origin: string; host: string } {
  const url = new URL(req.url);
  return { origin: url.origin, host: url.host };
}

/**
 * CSRF guard for state-changing auth endpoints: the browser always sends
 * Origin on a cross-origin or same-origin fetch POST. It must be ours, and
 * the body must be JSON (a form post cannot set that content type).
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get('origin');
  if (!origin || origin !== requestOrigin(req).origin) {
    throw new HttpError(403, 'FORBIDDEN', 'Cross-site request refused.');
  }
  const ct = req.headers.get('content-type') ?? '';
  if (req.method !== 'DELETE' && !/^application\/json\b/i.test(ct)) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON.');
  }
}

export async function serverClient(): Promise<SupabaseClient> {
  const c = await createSupabaseServerClient();
  if (!c) throw supabaseNotConfigured();
  return c;
}

/** The signed-in user's id, or null. */
export async function currentUserId(server: SupabaseClient): Promise<string | null> {
  const { data } = await server.auth.getUser();
  return data.user?.id ?? null;
}
