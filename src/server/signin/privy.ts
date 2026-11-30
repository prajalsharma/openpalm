// Privy social sign-in, server side. Privy is used for the login moment only:
// we verify its access token, read the verified email (if any), map the Privy
// DID to an openpalm_identities row and start our own Supabase session.
//
// Config: NEXT_PUBLIC_PRIVY_APP_ID + PRIVY_APP_SECRET (server only). Optional
// PRIVY_VERIFICATION_KEY (the app's ES256 public key from the Privy dashboard)
// skips the JWKS fetch. Unset app id or secret → the option is hidden.
import 'server-only';
import { HttpError } from '@/server/http';
import type { VerifiedIdentity } from './accounts';

export interface PrivyConfig {
  appId: string;
  appSecret: string;
  verificationKey?: string;
}

export function privyConfig(env: NodeJS.ProcessEnv = process.env): PrivyConfig | null {
  const appId = env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  const appSecret = env.PRIVY_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  const verificationKey = env.PRIVY_VERIFICATION_KEY?.trim().replace(/\\n/g, '\n') || undefined;
  return { appId, appSecret, verificationKey };
}

export function privyNotConfigured(): HttpError {
  return new HttpError(503, 'PRIVY_NOT_CONFIGURED', 'Social sign-in is not set up on this server.');
}

/** The parts of a Privy user we read. Mirrors @privy-io/node `User`. */
export interface PrivyUserLike {
  id: string;
  linked_accounts: Array<{ type: string; address?: string | null; email?: string | null; username?: string | null; name?: string | null }>;
}

export interface PrivyGateway {
  /** Verify an access token; return the Privy user id (DID). Throws when invalid. */
  verifyAccessToken(token: string): Promise<{ userId: string; appId: string }>;
  getUser(userId: string): Promise<PrivyUserLike>;
}

export async function createPrivyGateway(cfg: PrivyConfig): Promise<PrivyGateway> {
  const { PrivyClient } = await import('@privy-io/node');
  const client = new PrivyClient({ appId: cfg.appId, appSecret: cfg.appSecret, jwtVerificationKey: cfg.verificationKey });
  return {
    async verifyAccessToken(token) {
      const claims = await client.utils().auth().verifyAccessToken(token);
      return { userId: claims.user_id, appId: claims.app_id };
    },
    async getUser(userId) {
      return (await client.users()._get(userId)) as unknown as PrivyUserLike;
    },
  };
}

/** Methods whose email Privy (or the OAuth provider) has verified. */
const VERIFIED_EMAIL_TYPES = new Set(['email', 'google_oauth', 'apple_oauth']);

export function identityFromPrivyUser(user: PrivyUserLike): VerifiedIdentity {
  let email: string | null = null;
  let label = 'Social sign-in';
  for (const a of user.linked_accounts ?? []) {
    const addr = a.type === 'email' ? a.address : a.email;
    if (!email && VERIFIED_EMAIL_TYPES.has(a.type) && typeof addr === 'string' && addr.includes('@')) email = addr;
    if (a.type === 'google_oauth') label = `Google · ${a.email ?? ''}`.trim();
    else if (a.type === 'apple_oauth') label = `Apple${a.email ? ` · ${a.email}` : ''}`;
    else if (a.type === 'twitter_oauth') label = `X${a.username ? ` · @${a.username}` : ''}`;
    else if (a.type === 'email' && label === 'Social sign-in') label = `Email · ${a.address ?? ''}`.trim();
  }
  const twitter = user.linked_accounts?.find((a) => a.type === 'twitter_oauth');
  const google = user.linked_accounts?.find((a) => a.type === 'google_oauth');
  const displayName = google?.name || (twitter?.username ? `@${twitter.username}` : null) || (email ? email.split('@')[0]! : 'OpenPalm member');
  return { provider: 'privy', subject: user.id, label: label.slice(0, 200), email, displayName };
}

/**
 * Verify a Privy access token and return the identity it proves. Any failure
 * (bad signature, wrong app, expired, Privy unreachable) is a 401 with one
 * generic message.
 */
export async function verifyPrivyLogin(gateway: PrivyGateway, cfg: PrivyConfig, accessToken: string): Promise<VerifiedIdentity> {
  let userId: string;
  try {
    const claims = await gateway.verifyAccessToken(accessToken);
    if (claims.appId !== cfg.appId) throw new Error('app mismatch');
    userId = claims.userId;
  } catch {
    throw new HttpError(401, 'PRIVY_TOKEN_INVALID', 'That sign-in could not be verified. Try again.');
  }
  if (typeof userId !== 'string' || !/^did:privy:[A-Za-z0-9]{8,64}$/.test(userId)) {
    throw new HttpError(401, 'PRIVY_TOKEN_INVALID', 'That sign-in could not be verified. Try again.');
  }
  let user: PrivyUserLike;
  try {
    user = await gateway.getUser(userId);
  } catch {
    throw new HttpError(502, 'PRIVY_UNAVAILABLE', 'Could not reach the sign-in provider. Try again in a moment.');
  }
  if (user.id !== userId) throw new HttpError(401, 'PRIVY_TOKEN_INVALID', 'That sign-in could not be verified. Try again.');
  return identityFromPrivyUser(user);
}
