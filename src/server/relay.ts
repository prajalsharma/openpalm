// POST /api/relay/attest — fee-sponsored relay for reviewer attestations.
//
// A reviewer proves `attest` / `submitEvidence` on their own device and sends
// the PROVEN transaction here; the platform wallet balances it with DUST and
// submits (Agent 1's signing path, behind the RelaySubmitter seam). This
// module owns the HTTP contract: decode, allow-list, rate limit, audit log.
//
// Allow-list (fail closed):
//   * the transaction is proven (header proof marker) and for this network;
//   * it carries ≥ 1 contract action and EVERY action is a ContractCall to the
//     campaign's registry address with entry point `attest` or `submitEvidence`
//     (no deploys, no maintenance updates, no other contracts/entry points);
//   * it moves NO value: no shielded (Zswap) inputs/outputs/transients and no
//     unshielded inputs/outputs — the sponsor pays fees, never a transfer;
//   * size ≤ ledger tx limit.
// Not checked here (honest limit): that the call's `id` argument equals the
// campaignId in the request body — reading it needs transcript decoding. The
// contract itself enforces the reviewer key for that campaign, so a mismatch
// can only waste the sponsor's DUST, which the rate limit bounds.
import { createHash } from 'node:crypto';
import type { Hex, NetworkId } from '@/lib/chain/types';
import { deserializeOffer, detectNetwork, LEDGER_TX_BYTE_LIMIT, OfferCodecError } from '@/lib/midnight/offers/codec';

export const RELAY_ENTRY_POINTS = ['attest', 'submitEvidence'] as const;
export type RelayEntryPoint = (typeof RELAY_ENTRY_POINTS)[number];

export type RelayRejectCode =
  | 'BAD_ENCODING'
  | 'BAD_TRANSACTION'
  | 'NOT_PROVEN'
  | 'WRONG_NETWORK'
  | 'TOO_LARGE'
  | 'NO_CONTRACT_CALL'
  | 'NOT_A_CALL'
  | 'WRONG_CONTRACT'
  | 'ENTRY_POINT_NOT_ALLOWED'
  | 'MOVES_VALUE';

export type RelayCheck =
  | { ok: true; payloadSha256: Hex; entryPoints: RelayEntryPoint[]; sizeBytes: number }
  | { ok: false; code: RelayRejectCode; message: string };

export function decodeRelayPayload(tx: string, encoding: 'hex' | 'base64'): Uint8Array | null {
  const s = tx.trim();
  if (encoding === 'hex') {
    const h = s.replace(/^0x/i, '');
    if (h.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(h)) return null;
    return Uint8Array.from(Buffer.from(h, 'hex'));
  }
  if (!/^[A-Za-z0-9+/_-]+=*$/.test(s)) return null;
  return Uint8Array.from(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
}

function entryPointName(e: Uint8Array | string): string {
  if (typeof e === 'string') {
    const hex = e.replace(/^0x/, '');
    if (hex.length % 2 === 0 && /^[0-9a-f]+$/i.test(hex)) {
      const t = Buffer.from(hex, 'hex').toString('utf8');
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) return t;
    }
    return e;
  }
  return Buffer.from(e).toString('utf8');
}

const reject = (code: RelayRejectCode, message: string): RelayCheck => ({ ok: false, code, message });

/** Pure validation of a relay payload against the allow-list. */
export function checkRelayTransaction(bytes: Uint8Array, opts: { registryAddress: Hex; network: NetworkId }): RelayCheck {
  if (bytes.length === 0) return reject('BAD_ENCODING', 'Empty transaction.');
  if (bytes.length > LEDGER_TX_BYTE_LIMIT) return reject('TOO_LARGE', 'Transaction exceeds the ledger size limit.');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tx: any;
  try {
    const d = deserializeOffer(bytes);
    if (d.header.proof !== 'proof' || d.header.signature !== 'signature') return reject('NOT_PROVEN', 'The transaction must be proven and signed on your device first.');
    tx = d.tx;
  } catch (e) {
    return reject('BAD_TRANSACTION', e instanceof OfferCodecError ? e.message.slice(0, 200) : 'Not a Midnight transaction.');
  }
  try {
    const n = detectNetwork(tx);
    if (n !== opts.network) return reject('WRONG_NETWORK', `Transaction is for ${n}, this service runs ${opts.network}.`);
  } catch (e) {
    return reject('BAD_TRANSACTION', e instanceof Error ? e.message.slice(0, 200) : 'network check failed');
  }

  // No value movement at all.
  const zswapOffers = [tx.guaranteedOffer, ...(tx.fallibleOffer ? [...tx.fallibleOffer.values()] : [])].filter(Boolean);
  for (const o of zswapOffers) {
    if ((o.inputs?.length ?? 0) + (o.outputs?.length ?? 0) + (o.transients?.length ?? 0) > 0) {
      return reject('MOVES_VALUE', 'A sponsored attestation may not move shielded tokens.');
    }
  }
  const registry = opts.registryAddress.toLowerCase();
  const entryPoints = new Set<RelayEntryPoint>();
  let calls = 0;
  const intents = tx.intents ? [...tx.intents.values()] : [];
  for (const intent of intents) {
    for (const u of [intent.guaranteedUnshieldedOffer, intent.fallibleUnshieldedOffer]) {
      if (u && ((u.inputs?.length ?? 0) > 0 || (u.outputs?.length ?? 0) > 0)) return reject('MOVES_VALUE', 'A sponsored attestation may not move unshielded tokens.');
    }
    for (const a of intent.actions ?? []) {
      // ContractCall has entryPoint; ContractDeploy / MaintenanceUpdate do not.
      if (!a || typeof a !== 'object' || !('entryPoint' in a)) return reject('NOT_A_CALL', 'Only contract calls can be relayed (no deploys or maintenance updates).');
      if (String(a.address).toLowerCase() !== registry) return reject('WRONG_CONTRACT', 'Only calls to the OpenPalm registry can be relayed.');
      const ep = entryPointName(a.entryPoint);
      if (!(RELAY_ENTRY_POINTS as readonly string[]).includes(ep)) return reject('ENTRY_POINT_NOT_ALLOWED', `Entry point "${ep.slice(0, 40)}" is not relayable.`);
      entryPoints.add(ep as RelayEntryPoint);
      calls++;
    }
  }
  if (calls === 0) return reject('NO_CONTRACT_CALL', 'The transaction calls no contract.');
  return { ok: true, payloadSha256: createHash('sha256').update(bytes).digest('hex'), entryPoints: [...entryPoints].sort(), sizeBytes: bytes.length };
}

// ───────── Submitter seam (Agent 1) ─────────

export interface RelaySubmitResult {
  txHash: Hex;
  blockHeight: number | null;
}

export interface RelaySubmitter {
  /** Balance with platform DUST, sign, submit; resolves when the node accepted it (not necessarily finalized). */
  submitSponsored(txBytes: Uint8Array): Promise<RelaySubmitResult>;
}

let submitter: RelaySubmitter | null | undefined;

export function registerRelaySubmitter(s: RelaySubmitter | null): void {
  submitter = s;
}

/**
 * Registration-only: the platform-wallet path (Agent 1) calls
 * registerRelaySubmitter() at boot. Not registered ⇒ the route answers 503
 * RELAY_UNAVAILABLE after validating (and logging) the payload.
 */
export async function getRelaySubmitter(): Promise<RelaySubmitter | null> {
  return submitter ?? null;
}
