// Server auth seam (used by Agent 2 routes and Agent 4 AI routes).
//
//   requireUser(roles?) → { userId, profile }   throws HttpError(401|403|503)
//   HttpError, toErrorResponse                   re-exported from ./http
//
// Role rule: `admin` satisfies every role list. An empty/omitted list means
// "any signed-in user".
import 'server-only';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Profile, UserRole } from '@/types/domain';
import { PROFILE_COLUMNS } from '@/lib/database/columns';
import { toProfile } from '@/lib/database/mappers';
import type { ProfileRow } from '@/lib/database/rows';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { HttpError, supabaseNotConfigured } from './http';

export { HttpError, toErrorResponse } from './http';

export interface AuthContext {
  userId: string;
  profile: Profile;
}

/** Comma-separated ADMIN_EMAILS; only verified (confirmed) emails are promoted. */
export function adminEmailsFromEnv(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function roleAllowed(role: UserRole, roles?: readonly UserRole[]): boolean {
  if (!roles || roles.length === 0) return true;
  return role === 'admin' || roles.includes(role);
}

async function loadProfile(client: SupabaseClient, userId: string): Promise<Profile | null> {
  const { data, error } = await client.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  if (error) {
    console.error('[auth] profile read failed', error.code ?? '');
    throw new HttpError(500, 'INTERNAL', 'Could not load your profile.');
  }
  return data ? toProfile(data as unknown as ProfileRow) : null;
}

/**
 * Promote a user listed in ADMIN_EMAILS (confirmed email only) to admin.
 * Idempotent; records an audit event. Returns the (possibly updated) profile.
 */
async function maybeBootstrapAdmin(user: User, profile: Profile): Promise<Profile> {
  if (profile.role === 'admin' || !user.email || !user.email_confirmed_at) return profile;
  if (!adminEmailsFromEnv().has(user.email.toLowerCase())) return profile;
  const admin = getSupabaseAdminClient();
  if (!admin) return profile;
  const { data, error } = await admin
    .from('profiles')
    .update({ role: 'admin', verification_status: 'verified' })
    .eq('id', user.id)
    .select(PROFILE_COLUMNS)
    .single();
  if (error || !data) {
    console.error('[auth] admin bootstrap failed', error?.code ?? '');
    return profile;
  }
  await admin.from('audit_events').insert({
    campaign_id: null,
    event_type: 'profile.admin_bootstrap',
    metadata: { source: 'ADMIN_EMAILS' },
    actor_id: user.id,
  });
  return toProfile(data as unknown as ProfileRow);
}

/** Current user or null (no throw for anonymous). Throws 503 if Supabase is not configured. */
export async function getOptionalUser(): Promise<AuthContext | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) throw supabaseNotConfigured();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const profile = await loadProfile(supabase, data.user.id);
  if (!profile) return null;
  return { userId: data.user.id, profile: await maybeBootstrapAdmin(data.user, profile) };
}

export async function requireUser(roles?: UserRole[]): Promise<{ userId: string; profile: Profile }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) throw supabaseNotConfigured();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  const stored = await loadProfile(supabase, data.user.id);
  if (!stored) {
    throw new HttpError(403, 'PROFILE_MISSING', 'Your account has no profile yet. Sign out and in again.');
  }
  const profile = await maybeBootstrapAdmin(data.user, stored);
  if (!roleAllowed(profile.role, roles)) {
    throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to do that.');
  }
  return { userId: data.user.id, profile };
}

/** Service-role client or 503. Callers must authorize first. */
export function requireAdminClient(): SupabaseClient {
  const admin = getSupabaseAdminClient();
  if (!admin) throw supabaseNotConfigured();
  return admin;
}
