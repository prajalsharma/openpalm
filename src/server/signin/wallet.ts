// "Sign in with Midnight": nonce issue and the ordered, fail-closed verification.
//
//   1. message parses (strict, canonical)
//   2. domain and URI match the request host/origin; network matches ours
//   3. issued-at / expiration are sane and unexpired
//   4. nonce exists, unexpired, unused, bound to this address + network → marked used (atomic)
//   5. the signature verifies over the exact signed bytes, by the key behind the address
import 'server-only';
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError, dbError } from '@/server/http';
import { parseSignInMessage, SignInMessageError, type SignInMessageFields } from '@/lib/auth/siwm';
export { shortAddress } from '@/lib/auth/siwm';
import { unshieldedAddressHex, verifyMidnightSignature, type SignatureCheck, type WalletSignature } from './midnight-signature';

/** Max age of a signed message, and allowed clock skew between browser and server. */
export const NONCE_TTL_MS = 5 * 60_000;
export const CLOCK_SKEW_MS = 60_000;

/** On unless WALLET_SIGNIN_ENABLED is exactly "false". Verification itself always fails closed. */
export function walletSignInEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.WALLET_SIGNIN_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
}

export function walletSignInDisabled(): HttpError {
  return new HttpError(503, 'WALLET_SIGNIN_DISABLED', 'Wallet sign-in is switched off on this server. Use another option.');
}

export function newNonce(): string {
  return randomBytes(16).toString('hex');
}

export interface IssuedNonce {
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}

export async function issueNonce(admin: SupabaseClient, address: string, networkId: string): Promise<IssuedNonce> {
  if (!(await unshieldedAddressHex(address, networkId))) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'That is not an unshielded address on this network.');
  }
  const nonce = newNonce();
  const { data, error } = await admin
    .from('openpalm_wallet_nonces')
    .insert({ nonce, address, network: networkId })
    .select('created_at,expires_at')
    .single();
  if (error || !data) dbError('nonce insert', error);
  // Best-effort housekeeping; never blocks sign-in.
  void admin.rpc('openpalm_purge_wallet_nonces').then(
    () => undefined,
    () => undefined,
  );
  return {
    nonce,
    issuedAt: new Date(data.created_at as string).toISOString(),
    expirationTime: new Date(data.expires_at as string).toISOString(),
  };
}

export interface VerifyContext {
  /** Host of this request, e.g. "openpalm.vercel.app". */
  host: string;
  /** Origin of this request, e.g. "https://openpalm.vercel.app". */
  origin: string;
  networkId: string;
  now: number;
}

export interface VerifyDeps {
  consumeNonce(nonce: string, address: string, networkId: string): Promise<boolean>;
  verifySignature(message: string, sig: WalletSignature, address: string, networkId: string): Promise<SignatureCheck>;
}

export function supabaseNonceConsumer(admin: SupabaseClient): VerifyDeps['consumeNonce'] {
  return async (nonce, address, networkId) => {
    const { data, error } = await admin.rpc('openpalm_consume_wallet_nonce', { p_nonce: nonce, p_address: address, p_network: networkId });
    if (error) dbError('nonce consume', error);
    return data === true;
  };
}

export const defaultVerifyDeps = (admin: SupabaseClient): VerifyDeps => ({
  consumeNonce: supabaseNonceConsumer(admin),
  verifySignature: verifyMidnightSignature,
});

const reject = (code: string, message: string) => new HttpError(401, code, message);

export async function verifyWalletSignIn(
  input: { message: string } & WalletSignature,
  ctx: VerifyContext,
  deps: VerifyDeps,
): Promise<SignInMessageFields> {
  let f: SignInMessageFields;
  try {
    f = parseSignInMessage(input.message);
  } catch (e) {
    if (e instanceof SignInMessageError) throw new HttpError(400, 'BAD_MESSAGE', 'The sign-in message is not valid.');
    throw e;
  }
  if (f.domain !== ctx.host || f.uri !== ctx.origin) throw reject('DOMAIN_MISMATCH', 'This sign-in message was made for another site.');
  if (f.networkId !== ctx.networkId) throw reject('WRONG_NETWORK', 'Your wallet is on a different Midnight network.');

  const issued = Date.parse(f.issuedAt);
  const expires = Date.parse(f.expirationTime);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) || expires <= issued || expires - issued > NONCE_TTL_MS + CLOCK_SKEW_MS) {
    throw new HttpError(400, 'BAD_MESSAGE', 'The sign-in message is not valid.');
  }
  if (issued > ctx.now + CLOCK_SKEW_MS || expires <= ctx.now) throw reject('EXPIRED', 'This sign-in request expired. Start again.');

  // Single use, bound to the address and network the nonce was issued for.
  if (!(await deps.consumeNonce(f.nonce, f.address, f.networkId))) {
    throw reject('NONCE_INVALID', 'This sign-in request was already used or has expired. Start again.');
  }

  const check = await deps.verifySignature(input.message, input, f.address, f.networkId);
  if (!check.ok) {
    if (check.reason === 'UNSUPPORTED_SCHEME') throw reject('UNSUPPORTED_SCHEME', 'Your wallet signed with a scheme OpenPalm does not accept yet.');
    if (check.reason === 'ADDRESS_MISMATCH') throw reject('ADDRESS_MISMATCH', 'The signing key does not belong to that address.');
    throw reject('BAD_SIGNATURE', 'The wallet signature did not verify.');
  }
  return f;
}
