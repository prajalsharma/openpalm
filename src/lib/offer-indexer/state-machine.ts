// Offer status machine (src/types/offers.ts OfferStatus). Explicit transition
// table + guard; every status change in the indexer goes through `transition`
// or `decide`, so an illegal move is a bug that throws, never a silent write.
//
//   RECEIVED → DECODING → VERIFYING → ROOT_PENDING → LIVE → SETTLEMENT_PENDING → SETTLED
//                 │           │            │           │            │
//                 ▼           ▼            ▼           ▼            ▼
//              INVALID     REJECTED     EXPIRED    CONSUMED   (back to LIVE on batch failure)
//
// LIVE requires ALL of: decode OK, two-sided, proof present, campaign matched
// + terms valid, every input root known & recent, no input nullifier spent,
// not past expiry. Anything else is a lower state with a reason.
import type { OfferStatus } from '@/types/offers';

export const OFFER_STATUSES: readonly OfferStatus[] = [
  'RECEIVED',
  'DECODING',
  'VERIFYING',
  'ROOT_PENDING',
  'LIVE',
  'SETTLEMENT_PENDING',
  'SETTLED',
  'CONSUMED',
  'EXPIRED',
  'INVALID',
  'REJECTED',
];

/** Allowed transitions. A status absent from its own list cannot self-transition (idempotent no-op instead). */
export const TRANSITIONS: Readonly<Record<OfferStatus, readonly OfferStatus[]>> = {
  RECEIVED: ['DECODING', 'INVALID', 'REJECTED'],
  DECODING: ['VERIFYING', 'INVALID', 'REJECTED'],
  VERIFYING: ['ROOT_PENDING', 'LIVE', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED'],
  ROOT_PENDING: ['LIVE', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED'],
  LIVE: ['SETTLEMENT_PENDING', 'ROOT_PENDING', 'CONSUMED', 'EXPIRED'],
  SETTLEMENT_PENDING: ['SETTLED', 'LIVE', 'CONSUMED', 'EXPIRED'],
  SETTLED: [],
  CONSUMED: [],
  EXPIRED: [],
  INVALID: [],
  REJECTED: [],
};

export const TERMINAL_STATUSES: ReadonlySet<OfferStatus> = new Set(['SETTLED', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED']);
/** Statuses the monitor keeps re-checking. */
export const MONITORED_STATUSES: readonly OfferStatus[] = ['ROOT_PENDING', 'LIVE', 'SETTLEMENT_PENDING'];
/** Statuses that count toward "gross pledge demand". */
export const OPEN_STATUSES: readonly OfferStatus[] = ['ROOT_PENDING', 'LIVE', 'SETTLEMENT_PENDING'];

export function isTerminal(s: OfferStatus): boolean {
  return TERMINAL_STATUSES.has(s);
}

export function canTransition(from: OfferStatus, to: OfferStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class IllegalTransitionError extends Error {
  constructor(
    readonly from: OfferStatus,
    readonly to: OfferStatus,
  ) {
    super(`illegal offer transition ${from} → ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

export function assertTransition(from: OfferStatus, to: OfferStatus): void {
  if (!canTransition(from, to)) throw new IllegalTransitionError(from, to);
}

/** Evidence gathered for one offer. `null` = not known / not checked. */
export interface OfferEvidence {
  decodeOk: boolean;
  twoSided: boolean;
  proofPresent: boolean;
  /** campaign derived from wants[].token AND terms validation passed */
  campaignMatched: boolean;
  termsValid: boolean;
  /** true = every input root is known and inside the recency window; false = at least one unknown/stale; null = unchecked */
  rootsKnown: boolean | null;
  /** any input nullifier observed spent on chain */
  anySpent: boolean;
  /** derived expiry is in the past (root window / intent ttl / deadline) */
  expired: boolean;
  /** an offer that was SETTLED by a confirmed batch */
  settledConfirmed: boolean;
  /** offer currently referenced by an open (PLANNED/PROVING/SUBMITTED) batch */
  inOpenBatch: boolean;
}

export interface Decision {
  status: OfferStatus;
  reason: string;
}

/**
 * Pure decision: given the current status and the evidence, what status should
 * the offer be in now, and why. Returns the current status (no-op) when nothing
 * changes. Never returns an illegal transition.
 */
export function decide(current: OfferStatus, ev: OfferEvidence): Decision {
  if (isTerminal(current)) return { status: current, reason: 'terminal' };

  // Hard facts first: a confirmed settlement is final; a spent input kills the offer.
  if (ev.settledConfirmed && canTransition(current, 'SETTLED')) return { status: 'SETTLED', reason: 'settlement_confirmed' };
  if (!ev.decodeOk) return pick(current, 'INVALID', 'decode_failed');
  if (!ev.twoSided) return pick(current, 'REJECTED', 'not_two_sided');
  if (!ev.proofPresent) return pick(current, 'REJECTED', 'unproven');
  if (!ev.campaignMatched) return pick(current, 'REJECTED', 'no_registered_campaign_for_wanted_token');
  if (!ev.termsValid) return pick(current, 'REJECTED', 'terms_mismatch');
  if (ev.anySpent) return pick(current, 'CONSUMED', 'input_nullifier_spent');
  if (ev.expired) return pick(current, 'EXPIRED', 'expired');

  if (ev.inOpenBatch) {
    if (current === 'SETTLEMENT_PENDING') return { status: current, reason: 'in_open_batch' };
    if (canTransition(current, 'SETTLEMENT_PENDING')) return { status: 'SETTLEMENT_PENDING', reason: 'in_open_batch' };
  } else if (current === 'SETTLEMENT_PENDING') {
    // Batch failed/abandoned and the inputs are still live: back on the book.
    return { status: 'LIVE', reason: 'batch_released' };
  }

  if (ev.rootsKnown === true) {
    if (current === 'LIVE') return { status: current, reason: 'verified' };
    return pick(current, 'LIVE', 'verified');
  }
  // Roots unknown or unchecked: fail closed.
  if (current === 'ROOT_PENDING') return { status: current, reason: ev.rootsKnown === null ? 'roots_unchecked' : 'root_unknown' };
  return pick(current, 'ROOT_PENDING', ev.rootsKnown === null ? 'roots_unchecked' : 'root_unknown');
}

/** Move toward `target`, walking through the pipeline states when a direct edge does not exist. */
function pick(current: OfferStatus, target: OfferStatus, reason: string): Decision {
  if (current === target) return { status: current, reason };
  if (canTransition(current, target)) return { status: target, reason };
  // Walk RECEIVED → DECODING → VERIFYING so early-stage rows can reach any verdict.
  const path: OfferStatus[] = ['RECEIVED', 'DECODING', 'VERIFYING'];
  let s = current;
  for (let i = path.indexOf(s); i >= 0 && i < path.length - 1; i++) {
    const next = path[i + 1]!;
    if (!canTransition(s, next)) break;
    s = next;
    if (canTransition(s, target)) return { status: target, reason };
  }
  return { status: current, reason: `no_path_to_${target.toLowerCase()}` };
}

/**
 * A decision may collapse the RECEIVED → DECODING → VERIFYING pipeline into one
 * tick. This returns the ordered path from `from` to `to` (excluding `from`),
 * or null if `to` is not reachable that way. Used by the store guard.
 */
export function pathTo(from: OfferStatus, to: OfferStatus): OfferStatus[] | null {
  if (from === to) return [];
  if (canTransition(from, to)) return [to];
  const pipeline: OfferStatus[] = ['RECEIVED', 'DECODING', 'VERIFYING'];
  const out: OfferStatus[] = [];
  let s = from;
  for (let i = pipeline.indexOf(s); i >= 0 && i < pipeline.length - 1; i++) {
    const next = pipeline[i + 1]!;
    if (!canTransition(s, next)) return null;
    out.push(next);
    s = next;
    if (canTransition(s, to)) return [...out, to];
  }
  return null;
}
