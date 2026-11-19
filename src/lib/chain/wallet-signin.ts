// "Sign in with Midnight", browser side. No ledger WASM: connects through
// discovery, asks the wallet for its unshielded address, gets a nonce, builds
// the message, has the wallet sign it (`signData`, text, unshielded key) and
// posts it to the server, which does every check.
'use client';

import { buildSignInMessage, networkLabel } from '@/lib/auth/siwm';
import { connectWallet, rememberWallet, toWalletConnectError, WalletConnectError } from './discovery';

const SIGN_TIMEOUT_MS = 120_000;

export function appNetworkId(): string {
  const n = (process.env.NEXT_PUBLIC_MIDNIGHT_NETWORK ?? 'local').trim();
  return n === 'preview' || n === 'preprod' ? n : 'undeployed';
}

export class SignInFlowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'SignInFlowError';
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
  } catch {
    throw new SignInFlowError('NETWORK', "Can't reach OpenPalm. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & T;
  if (!res.ok) throw new SignInFlowError(json.error?.code ?? 'UNKNOWN', json.error?.message ?? 'Sign-in failed. Try again.');
  return json;
}

export interface WalletSignInResult {
  redirectTo?: string;
  linked?: boolean;
}

/** Throws WalletConnectError (connection) or SignInFlowError (signing / server). */
export async function signInWithMidnight(walletId: string, opts: { intent: 'signin' | 'link'; next?: string }): Promise<WalletSignInResult> {
  const networkId = appNetworkId();
  const label = networkLabel(networkId);
  const { api } = await connectWallet(walletId, networkId, label);

  if (typeof api.signData !== 'function') {
    throw new SignInFlowError('NO_SIGN_DATA', 'This wallet cannot sign messages yet. Update it, or use another option.');
  }
  try {
    await api.hintUsage?.(['getUnshieldedAddress', 'signData']);
  } catch {
    /* optional; some wallets do not implement it */
  }

  let address: string;
  try {
    ({ unshieldedAddress: address } = await api.getUnshieldedAddress());
  } catch (e) {
    throw toWalletConnectError(e, label);
  }

  const n = await postJson<{ nonce: string; issuedAt: string; expirationTime: string; networkId: string }>('/api/auth/wallet/nonce', { address });
  if (n.networkId !== networkId) throw new SignInFlowError('WRONG_NETWORK', `OpenPalm runs on ${networkLabel(n.networkId)}.`);
  const message = buildSignInMessage({
    domain: window.location.host,
    address,
    uri: window.location.origin,
    networkId,
    nonce: n.nonce,
    issuedAt: n.issuedAt,
    expirationTime: n.expirationTime,
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let sig: { signature: string; verifyingKey: string; scheme?: string };
  try {
    sig = (await Promise.race([
      api.signData(message, { encoding: 'text', keyType: 'unshielded' }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new WalletConnectError('TIMEOUT', 'The wallet did not answer. Open it and try again.')), SIGN_TIMEOUT_MS);
      }),
    ])) as typeof sig;
  } catch (e) {
    throw toWalletConnectError(e, label);
  } finally {
    clearTimeout(timer);
  }

  const result = await postJson<WalletSignInResult>('/api/auth/wallet/verify', {
    message,
    signature: sig.signature,
    verifyingKey: sig.verifyingKey,
    ...(typeof sig.scheme === 'string' ? { scheme: sig.scheme } : {}),
    next: opts.next,
    intent: opts.intent,
  });
  rememberWallet(walletId);
  return result;
}
