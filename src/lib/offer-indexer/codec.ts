// Offer codec used by the indexer (decode-only path).
//
// Delegates to Agent 1's canonical codec (src/lib/midnight/offers/codec.ts),
// which is pure (no network) and reads the stage markers from the serialized
// header. This wrapper only (a) lifts the structural facts the state machine
// needs (proof present, two-sided, inputs, intent ttl) and (b) maps codec
// errors onto the indexer's INVALID / REJECTED reasons. `setOfferCodec` lets
// tests inject a decoder; the default is always the real one.
//
// Nothing is trusted from the maker: gives/wants come from the transaction's
// deltas, nullifiers + roots from its inputs, offerId = sha256(raw bytes).
import type { Hex, NetworkId } from '@/lib/chain/types';
import {
  decodeOffer as decodeWithLedger,
  deserializeOffer,
  detectNetwork,
  verifyOfferProofs,
  encodeOffer as encodeWithLedger,
  hasContractActions,
  offerIdOf as offerIdWithLedger,
  OfferCodecError,
  type OfferCodecErrorCode,
} from '@/lib/midnight/offers/codec';
import type { DecodedOffer } from '@/types/offers';

export type OfferDecodeErrorCode =
  | 'BAD_INPUT'
  | 'BAD_BECH32'
  | 'TOO_LARGE'
  | 'BAD_DESERIALIZE'
  | 'UNKNOWN_NETWORK'
  | 'NOT_A_SWAP'
  | 'NO_INPUT'
  | 'UNKNOWN_TOKEN_TAG';

export class OfferDecodeError extends Error {
  constructor(
    readonly code: OfferDecodeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OfferDecodeError';
  }
}

/** DecodedOffer plus the format-level facts the state machine needs. */
export interface DecodedOfferDetails extends DecodedOffer {
  /** Header says proofs are present (not proof-preimage, not erased) and signatures are present. */
  proofPresent: boolean;
  /** Earliest intent TTL in the transaction (ISO), if any intent is present. */
  intentTtl: string | null;
  /** The transaction carries contract calls (a pledge offer must not). */
  hasContractActions: boolean;
  /** Stage markers read from the header, for diagnostics. */
  markers: { signature: string; proof: string; binding: string };
}

export interface OfferCodec {
  decodeOffer(input: string | Uint8Array): Promise<DecodedOfferDetails>;
  /** Cryptographic check of the offer's ZK proofs + signatures (CPU-heavy, pure). */
  verifyProofs?(bytes: Uint8Array, now?: Date): Promise<{ ok: true } | { ok: false; reason: string }>;
  offerIdOf(bytes: Uint8Array): Promise<Hex>;
  encodeOffer(bytes: Uint8Array): Promise<string>;
}

/** Hard cap on an offer file accepted by POST /v1/offers (1-in/2-out proven ≈ 15 KB). */
export const MAX_OFFER_BYTES = 64 * 1024;

const ERROR_MAP: Record<OfferCodecErrorCode, OfferDecodeErrorCode | null> = {
  BAD_ENCODING: 'BAD_BECH32',
  BAD_HEADER: 'BAD_DESERIALIZE',
  BAD_DESERIALIZE: 'BAD_DESERIALIZE',
  NOT_PROVEN: null, // not thrown: we decode with requireProven=false and report it as a REJECTED reason
  PROOF_ERASED: null,
  SIGNATURE_ERASED: null,
  NO_INPUT: 'NO_INPUT',
  ONE_SIDED: 'NOT_A_SWAP',
  HAS_CONTRACT_ACTIONS: null,
  UNKNOWN_NETWORK: 'UNKNOWN_NETWORK',
  WRONG_NETWORK: null,
  TOO_LARGE: 'TOO_LARGE',
  PROOF_INVALID: 'BAD_DESERIALIZE',
};

async function decodeOffer(input: string | Uint8Array): Promise<DecodedOfferDetails> {
  if (typeof input !== 'string' && !(input instanceof Uint8Array)) {
    throw new OfferDecodeError('BAD_INPUT', 'offer must be a swapoffer1… string or raw bytes');
  }
  if (typeof input === 'string' && input.length > MAX_OFFER_BYTES * 2) throw new OfferDecodeError('TOO_LARGE', 'offer is larger than the 64 KB limit');
  try {
    const d = decodeWithLedger(input, { requireProven: false, requireTwoSided: false, rejectContractActions: false, maxBytes: MAX_OFFER_BYTES });
    const { tx, header, segments: _s, intentTtl, ...rest } = d;
    return {
      ...rest,
      proofPresent: header.proof === 'proof' && header.signature === 'signature',
      intentTtl: intentTtl ? intentTtl.toISOString() : null,
      hasContractActions: hasContractActions(tx),
      markers: { signature: header.signature, proof: header.proof, binding: header.binding },
    };
  } catch (e) {
    if (e instanceof OfferCodecError) {
      const code = ERROR_MAP[e.code] ?? 'BAD_DESERIALIZE';
      throw new OfferDecodeError(code, e.message.slice(0, 200));
    }
    if (e instanceof OfferDecodeError) throw e;
    throw new OfferDecodeError('BAD_DESERIALIZE', e instanceof Error ? e.message.slice(0, 200) : 'decode failed');
  }
}

export const localOfferCodec: OfferCodec = {
  decodeOffer,
  async offerIdOf(bytes) {
    return offerIdWithLedger(bytes);
  },
  async encodeOffer(bytes) {
    return encodeWithLedger(bytes);
  },
  async verifyProofs(bytes, now = new Date()) {
    try {
      const { tx } = deserializeOffer(bytes);
      return verifyOfferProofs(tx, detectNetwork(tx), now);
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message.slice(0, 200) : 'verification failed' };
    }
  },
};

/** OFFER_VERIFY_PROOFS=false disables proof verification at ingest (tests / emergency only). Default: on. */
export function proofVerificationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.OFFER_VERIFY_PROOFS ?? 'true').trim().toLowerCase() !== 'false';
}

let active: OfferCodec = localOfferCodec;

/** Swap the codec (tests). `null` restores the real one. */
export function setOfferCodec(c: OfferCodec | null): void {
  active = c ?? localOfferCodec;
}

export function getOfferCodec(): OfferCodec {
  return active;
}

/** Network of this deployment, used to reject offers built for another chain. */
export function expectedNetwork(env: NodeJS.ProcessEnv = process.env): NetworkId {
  const n = (env.NEXT_PUBLIC_MIDNIGHT_NETWORK ?? 'local').trim();
  return n === 'preview' || n === 'preprod' ? n : 'undeployed';
}
