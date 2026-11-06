// Small, dependency-free byte helpers shared by the server reader, the browser
// adapter and the node scripts. No Buffer (browser-safe).
import type { Hex, Role } from '@/lib/chain/types';

export const toHex = (b: Uint8Array): Hex => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Accepts optional 0x and any case; returns lowercase, no 0x. */
export const normalizeHex = (h: string): Hex => h.trim().toLowerCase().replace(/^0x/, '');

export const isHex = (h: string, bytes?: number): boolean => {
  const n = normalizeHex(h);
  return /^[0-9a-f]*$/.test(n) && n.length % 2 === 0 && (bytes === undefined || n.length === bytes * 2);
};

export const fromHex = (h: string): Uint8Array => {
  const n = normalizeHex(h);
  if (!isHex(n)) throw new Error('not a hex string');
  const out = new Uint8Array(n.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(n.slice(i * 2, i * 2 + 2), 16);
  return out;
};

/** The same 32 bytes as Compact's pad(32, s): UTF-8, zero-filled on the right. */
export const pad32 = (s: string): Uint8Array => {
  const utf8 = new TextEncoder().encode(s);
  if (utf8.length > 32) throw new Error(`"${s}" is longer than 32 bytes`);
  const out = new Uint8Array(32);
  out.set(utf8);
  return out;
};

export const randomBytes32 = (): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(32));

/** pad32("openpalm:<role>"): the role domain for CampaignEscrow.roleKey. */
export const roleDomain = (role: Role): Uint8Array => pad32(`openpalm:${role}`);

/** Domain separator MockShieldedUSD mints under. */
export const TUSD_DOMAIN = 'openpalm:tusd';
