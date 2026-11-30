// Accounts behind every sign-in method: find or create the Supabase auth user
// for a verified identity, link identities, and start a Supabase session.
//
// Methods:
//   email     the auth user's own email (Supabase magic link). Not stored in
//             openpalm_identities; "linked" when the email is real (not synthetic).
//   midnight  subject = Bech32m unshielded address (public by design: D13)
//   privy     subject = Privy DID ("did:privy:…")
//
// Users created here get a synthetic, undeliverable email under the reserved
// `.invalid` TLD (RFC 2606), so no email is ever sent to it and it can never
// match a real address or ADMIN_EMAILS.
import 'server-only';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError, dbError } from '@/server/http';
import { audit } from '@/server/campaigns';

export type IdentityProvider = 'midnight' | 'privy';

export interface VerifiedIdentity {
  provider: IdentityProvider;
  subject: string;
  /** Shown on the account page. */
  label: string;
  /** Provider-verified email, if any. Used to find an existing account. */
  email?: string | null;
  /** Initial display name for a new account. */
  displayName: string;
}

export interface IdentityRow {
  id: string;
  profile_id: string;
  provider: IdentityProvider;
  subject: string;
  label: string;
  created_at: string;
  last_used_at: string;
}

const SYNTHETIC_DOMAINS: Record<IdentityProvider | 'account', string> = {
  midnight: 'wallet.openpalm.invalid',
  privy: 'privy.openpalm.invalid',
  account: 'account.openpalm.invalid',
};

export function syntheticEmail(kind: IdentityProvider | 'account', subject: string): string {
  const h = createHash('sha256').update(`${kind}:${subject}`).digest('hex').slice(0, 24);
  return `${h}@${SYNTHETIC_DOMAINS[kind]}`;
}

export function isSyntheticEmail(email: string | null | undefined): boolean {
  return !email || /@[a-z]+\.openpalm\.invalid$/i.test(email);
}

export function normaliseEmail(email: string | null | undefined): string | null {
  const e = email?.trim().toLowerCase();
  return e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 320 ? e : null;
}

export async function findIdentity(admin: SupabaseClient, provider: IdentityProvider, subject: string): Promise<IdentityRow | null> {
  const { data, error } = await admin
    .from('openpalm_identities')
    .select('id,profile_id,provider,subject,label,created_at,last_used_at')
    .eq('provider', provider)
    .eq('subject', subject)
    .maybeSingle();
  if (error) dbError('identity read', error);
  return (data as IdentityRow | null) ?? null;
}

async function insertIdentity(admin: SupabaseClient, profileId: string, id: VerifiedIdentity): Promise<'inserted' | 'conflict'> {
  const { error } = await admin
    .from('openpalm_identities')
    .insert({ profile_id: profileId, provider: id.provider, subject: id.subject, label: id.label.slice(0, 200) });
  if (!error) return 'inserted';
  if (error.code === '23505') return 'conflict';
  dbError('identity insert', error);
}

async function profileIdByEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data, error } = await admin.from('profiles').select('id').eq('email', email).limit(1).maybeSingle();
  if (error) dbError('profile by email', error);
  return (data?.id as string | undefined) ?? null;
}

async function emailOf(admin: SupabaseClient, userId: string): Promise<string> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user?.email) {
    console.error('[signin] auth user read failed', error?.status ?? '');
    throw new HttpError(500, 'INTERNAL', 'Could not load your account.');
  }
  return data.user.email;
}

/**
 * Find or create the account for a verified identity. Returns the auth user id
 * and the email used to start the session.
 */
export async function resolveAccount(admin: SupabaseClient, id: VerifiedIdentity): Promise<{ userId: string; email: string; created: boolean }> {
  const existing = await findIdentity(admin, id.provider, id.subject);
  if (existing) {
    await admin.from('openpalm_identities').update({ last_used_at: new Date().toISOString(), label: id.label.slice(0, 200) }).eq('id', existing.id);
    return { userId: existing.profile_id, email: await emailOf(admin, existing.profile_id), created: false };
  }

  // A provider-verified email that already has an account: one person, one profile.
  const verifiedEmail = normaliseEmail(id.email);
  if (verifiedEmail) {
    const profileId = await profileIdByEmail(admin, verifiedEmail);
    if (profileId) {
      const r = await insertIdentity(admin, profileId, id);
      if (r === 'conflict') return resolveAccount(admin, { ...id, email: null });
      return { userId: profileId, email: await emailOf(admin, profileId), created: false };
    }
  }

  const email = verifiedEmail ?? syntheticEmail(id.provider, id.subject);
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { display_name: id.displayName.slice(0, 80) },
  });
  if (error || !data.user) {
    console.error('[signin] create user failed', error?.status ?? '', error?.code ?? '');
    throw new HttpError(500, 'INTERNAL', 'Could not create your account.');
  }
  const userId = data.user.id;
  const r = await insertIdentity(admin, userId, id);
  if (r === 'conflict') {
    // Lost a race with a parallel sign-in for the same identity: drop ours, use theirs.
    await admin.auth.admin.deleteUser(userId);
    const winner = await findIdentity(admin, id.provider, id.subject);
    if (!winner) throw new HttpError(409, 'CONFLICT', 'Sign-in collided with another attempt. Retry.');
    return { userId: winner.profile_id, email: await emailOf(admin, winner.profile_id), created: false };
  }
  return { userId, email, created: true };
}

/** Link an identity to a signed-in profile. 409 if it already belongs to someone else. */
export async function linkIdentity(admin: SupabaseClient, profileId: string, id: VerifiedIdentity): Promise<void> {
  const existing = await findIdentity(admin, id.provider, id.subject);
  if (existing) {
    if (existing.profile_id === profileId) return;
    throw new HttpError(409, 'IDENTITY_IN_USE', 'That sign-in method is already linked to another OpenPalm account.');
  }
  const r = await insertIdentity(admin, profileId, id);
  if (r === 'conflict') {
    const again = await findIdentity(admin, id.provider, id.subject);
    if (again?.profile_id !== profileId) {
      throw new HttpError(409, 'IDENTITY_IN_USE', 'That sign-in method is already linked to another OpenPalm account.');
    }
  }
  await audit(admin, { campaignId: null, type: 'auth.identity_linked', actorId: profileId, metadata: { method: id.provider } });
}

/** All sign-in methods on a profile: identities plus the email when it is real. */
export async function listMethods(admin: SupabaseClient, profileId: string): Promise<{ identities: IdentityRow[]; email: string | null }> {
  const { data, error } = await admin
    .from('openpalm_identities')
    .select('id,profile_id,provider,subject,label,created_at,last_used_at')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: true });
  if (error) dbError('identities list', error);
  const email = await emailOf(admin, profileId);
  return { identities: (data ?? []) as IdentityRow[], email: isSyntheticEmail(email) ? null : email };
}

/** Pure rule: a method may be removed only while another one remains. */
export function canRemoveMethod(identityCount: number, hasRealEmail: boolean): boolean {
  return identityCount + (hasRealEmail ? 1 : 0) > 1;
}

export async function unlinkIdentity(admin: SupabaseClient, profileId: string, identityId: string): Promise<void> {
  const { identities, email } = await listMethods(admin, profileId);
  const target = identities.find((i) => i.id === identityId);
  if (!target) throw new HttpError(404, 'NOT_FOUND', 'Sign-in method not found.');
  if (!canRemoveMethod(identities.length, email !== null)) {
    throw new HttpError(409, 'LAST_METHOD', 'Add another way to sign in before removing this one.');
  }
  const { error } = await admin.from('openpalm_identities').delete().eq('id', identityId).eq('profile_id', profileId);
  if (error) dbError('identity delete', error);
  await audit(admin, { campaignId: null, type: 'auth.identity_unlinked', actorId: profileId, metadata: { method: target.provider } });
}

/** Remove the real email from an account (replaced by a synthetic one). */
export async function unlinkEmail(admin: SupabaseClient, profileId: string): Promise<void> {
  const { identities, email } = await listMethods(admin, profileId);
  if (!email) throw new HttpError(404, 'NOT_FOUND', 'No email is linked.');
  if (!canRemoveMethod(identities.length, true)) {
    throw new HttpError(409, 'LAST_METHOD', 'Add another way to sign in before removing your email.');
  }
  const synthetic = syntheticEmail('account', profileId);
  const { error } = await admin.auth.admin.updateUserById(profileId, { email: synthetic, email_confirm: true });
  if (error) {
    console.error('[signin] email unlink failed', error.status ?? '');
    throw new HttpError(500, 'INTERNAL', 'Could not remove the email.');
  }
  await admin.from('profiles').update({ email: null }).eq('id', profileId);
  await audit(admin, { campaignId: null, type: 'auth.identity_unlinked', actorId: profileId, metadata: { method: 'email' } });
}

/**
 * Start a Supabase session for `email` on the cookie-bound server client:
 * mint a one-time magic-link token with the service role (no email is sent)
 * and redeem it at once. @supabase/ssr writes the httpOnly session cookies.
 */
export async function startSession(admin: SupabaseClient, server: SupabaseClient, email: string): Promise<void> {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error('[signin] link mint failed', error?.status ?? '');
    throw new HttpError(500, 'INTERNAL', 'Could not start your session.');
  }
  const { error: vErr } = await server.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
  if (vErr) {
    console.error('[signin] session start failed', vErr.status ?? '');
    throw new HttpError(500, 'INTERNAL', 'Could not start your session.');
  }
}

export async function auditSignIn(admin: SupabaseClient, userId: string, method: IdentityProvider | 'email', created: boolean): Promise<void> {
  await audit(admin, { campaignId: null, type: 'auth.sign_in', actorId: userId, metadata: { method, new_account: created } });
}
