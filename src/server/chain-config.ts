// Server-side chain constants derived from configuration (lazy: pulls in the
// ledger / compiled-contract WASM only when needed).
import type { Role } from '@/lib/chain/types';
import { HttpError } from './http';

const DEFAULT_REVIEW_WINDOW_DAYS = 90;

/** REVIEW_WINDOW_DAYS (default 90): reviewDeadline = funding deadline + window. */
export function reviewWindowSeconds(): number {
  const d = Number(process.env.REVIEW_WINDOW_DAYS ?? DEFAULT_REVIEW_WINDOW_DAYS);
  const days = Number.isFinite(d) && d >= 1 && d <= 730 ? Math.floor(d) : DEFAULT_REVIEW_WINDOW_DAYS;
  return days * 86_400;
}

export function reviewDeadlineFor(deadlineIso: string): string {
  return new Date(Date.parse(deadlineIso) + reviewWindowSeconds() * 1000).toISOString();
}

function pad32(s: string): Uint8Array {
  const b = new Uint8Array(32);
  b.set(new TextEncoder().encode(s).slice(0, 32));
  return b;
}

function fromHex(h: string): Uint8Array {
  return Uint8Array.from(Buffer.from(h, 'hex'));
}

/** tUSD token colour for this network: rawTokenType(pad32('openpalm:tusd'), NEXT_PUBLIC_TUSD_ADDRESS). null if unset. */
export async function configuredTokenColor(): Promise<string | null> {
  const addr = (process.env.NEXT_PUBLIC_TUSD_ADDRESS ?? '').trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(addr)) return null;
  const { rawTokenType } = await import('@midnight-ntwrk/midnight-js-protocol/ledger');
  return String(rawTokenType(pad32('openpalm:tusd'), addr)).toLowerCase();
}

export async function requireTokenColor(): Promise<string> {
  const c = await configuredTokenColor();
  if (!c) {
    throw new HttpError(503, 'TUSD_NOT_CONFIGURED', 'tUSD is not configured for this network (NEXT_PUBLIC_TUSD_ADDRESS).');
  }
  return c;
}

/** roleKey(role, campaignId, 32 zero bytes): the key anyone could derive. Never acceptable as a role key. */
export async function zeroSecretRoleKey(role: Role, campaignId: string): Promise<string> {
  const { pureCircuits } = await import('../../contracts/managed/CampaignEscrow/contract/index.js');
  const k = pureCircuits.roleKey(pad32(`openpalm:${role}`), fromHex(campaignId), new Uint8Array(32));
  return Buffer.from(k).toString('hex');
}
