// Midnight `signData` verification. VERSION-SENSITIVE: this is the only module
// that knows the signed-message envelope, the signature scheme and the ledger
// package. When the Ledger 9 upgrade lands, change it here and nowhere else.
//
// What the wallet signs (DApp Connector API spec, "Signing"):
//   "wallet receiving call to `signData` must prefix data with string
//    `midnight_signed_message:<data_size>:`, where `<data_size>` is data size in bytes."
//   https://github.com/midnightntwrk/midnight-dapp-connector-api/blob/main/SPECIFICATION.md
// Lace's implementation (input-output-hk/lace,
//   packages/lib/vendor/src/midnight-sign-data.ts `applyMidnightSignedMessagePrefix`)
// encodes the header as UTF-8 `midnight_signed_message:${bytes.length}:` and
// appends the decoded payload bytes (UTF-8 for encoding 'text'). Its golden test
// (packages/module/dapp-connector-midnight/test/dapp-connector/sign-data-schemes.test.ts)
// verifies with ledger-v8 `verifySignature(vk, utf8('midnight_signed_message:5:Hello'), sig)`
// and asserts the unprefixed bytes do NOT verify.
//
// Scheme: connector 4.0.1 (installed) returns no `scheme`; the current spec adds an
// optional `scheme`, absent = 'schnorr_bip340'. We request the default and accept
// only Schnorr/BIP-340. Anything else fails closed.
//
// Key ↔ address: ledger-v8 `addressFromKey(vk)` is the 32-byte unshielded address
// the wallet SDK derives (wallet-sdk-unshielded-wallet KeyStore.getAddress), and
// wallet-sdk-address-format `UnshieldedAddress` is its Bech32m form.
import 'server-only';
import { timingSafeEqual } from 'node:crypto';

export const SIGNED_MESSAGE_PREFIX = 'midnight_signed_message:';

/** The exact bytes a compliant wallet signs for `signData(text, { encoding: 'text' })`. */
export function signedMessageBytes(text: string): Uint8Array {
  const data = new TextEncoder().encode(text);
  const header = new TextEncoder().encode(`${SIGNED_MESSAGE_PREFIX}${data.length}:`);
  const out = new Uint8Array(header.length + data.length);
  out.set(header, 0);
  out.set(data, header.length);
  return out;
}

export interface WalletSignature {
  signature: string;
  verifyingKey: string;
  scheme?: string;
}

export type SignatureCheck =
  | { ok: true }
  | { ok: false; reason: 'UNSUPPORTED_SCHEME' | 'MALFORMED' | 'BAD_SIGNATURE' | 'ADDRESS_MISMATCH' | 'BAD_ADDRESS' };

const HEX = /^[0-9a-f]+$/;

/** Bech32m unshielded address → 32-byte address hex, or null when it is not one for this network. */
export async function unshieldedAddressHex(address: string, networkId: string): Promise<string | null> {
  try {
    const { MidnightBech32m, UnshieldedAddress } = await import('@midnightntwrk/wallet-sdk-address-format');
    const parsed = MidnightBech32m.parse(address);
    if (parsed.network !== networkId && !(networkId === 'mainnet' && parsed.network == null)) return null;
    const hex = UnshieldedAddress.codec.decode(networkId, parsed).hexString.toLowerCase();
    return HEX.test(hex) && hex.length === 64 ? hex : null;
  } catch {
    return null;
  }
}

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/**
 * Verify that `sig` is a valid signature by the key behind `address` over the
 * prefixed bytes of `message`. Never throws: any error is a failure.
 */
export async function verifyMidnightSignature(
  message: string,
  sig: WalletSignature,
  address: string,
  networkId: string,
): Promise<SignatureCheck> {
  if (sig.scheme !== undefined && sig.scheme !== 'schnorr_bip340') return { ok: false, reason: 'UNSUPPORTED_SCHEME' };
  const vk = typeof sig.verifyingKey === 'string' ? sig.verifyingKey.toLowerCase() : '';
  const signature = typeof sig.signature === 'string' ? sig.signature.toLowerCase() : '';
  // BIP-340: 32-byte x-only key (64 hex chars), 64-byte signature.
  if (!HEX.test(vk) || vk.length !== 64 || !HEX.test(signature) || signature.length !== 128) {
    return { ok: false, reason: 'MALFORMED' };
  }
  const claimed = await unshieldedAddressHex(address, networkId);
  if (!claimed) return { ok: false, reason: 'BAD_ADDRESS' };
  try {
    const ledger = await import('@midnightntwrk/ledger-v9');
    // Ledger 9 tags keys and signatures with their kind; only BIP-340 Schnorr is accepted here.
    const key = { tag: 'schnorr' as const, value: vk };
    const derived = String(ledger.addressFromKey(key)).toLowerCase();
    if (!sameHex(derived, claimed)) return { ok: false, reason: 'ADDRESS_MISMATCH' };
    const valid = ledger.verifySignature(key, signedMessageBytes(message), { tag: 'schnorr' as const, value: signature });
    return valid === true ? { ok: true } : { ok: false, reason: 'BAD_SIGNATURE' };
  } catch {
    return { ok: false, reason: 'BAD_SIGNATURE' };
  }
}
