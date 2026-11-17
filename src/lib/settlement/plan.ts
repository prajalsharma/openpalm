// Settlement PLANNING (pure): which LIVE pledge offers of a campaign can be
// settled together, in which batches. No network, no ledger WASM, no secrets.
//
// An offer is selected only if ALL of these hold (each failure is reported
// with a reason by explainPlan):
//   1. it is in the request's candidate set (first occurrence only: a replayed
//      offer id, or the same bytes posted twice, is counted once);
//   2. its liveness is LIVE (CONSUMED / EXPIRED / stale root / unknown ⇒ out;
//      the liveness source fails closed, so "unknown" never reads as LIVE);
//   3. it is for the campaign's network;
//   4. it wants exactly ONE leg: the campaign's allocation colour (shielded),
//      and gives exactly ONE leg: the campaign's funding colour (shielded);
//   5. give · priceDen == want · priceNum (exact price, no over/under pay);
//   6. minPledge ≤ give ≤ maxPledge;
//   7. it has backing inputs, none sharing a nullifier with an offer already
//      selected (same coin pledged twice — to this campaign or, when the
//      caller passes `reservedNullifiers`, in another pending batch);
//   8. it fits the remaining target and allocation cap given what the chain
//      has already settled.
// Selected offers are chunked so each batch has ≤ maxOffersPerTx offers and
// ≤ maxBatchOfferBytes of offer bytes.
import type { Hex } from '@/lib/chain/types';
import type { CampaignTerms, DecodedOffer, OfferLiveness, SettlementBatch, SettlementRequest } from '@/types/offers';

export type SkipReason =
  | 'NOT_REQUESTED'
  | 'DUPLICATE_OFFER'
  | 'NOT_LIVE'
  | 'WRONG_NETWORK'
  | 'WRONG_WANT'
  | 'WRONG_GIVE'
  | 'WRONG_PRICE'
  | 'BELOW_MIN_PLEDGE'
  | 'ABOVE_MAX_PLEDGE'
  | 'NO_BACKING_INPUT'
  | 'SHARED_NULLIFIER'
  | 'EXCEEDS_TARGET'
  | 'EXCEEDS_ALLOCATION'
  | 'TOO_LARGE';

export interface SkippedOffer {
  offerId: Hex;
  reason: SkipReason;
  detail?: string;
}

export interface PlanOptions {
  /** Hard cap per batch; the effective cap is min(this, req.maxOffersPerTx). */
  maxOffersPerTx?: number;
  /** Already settled on chain (registry `received` / `sold`). Default 0. */
  settled?: { funding: bigint; allocation: bigint };
  /** Byte budget for the offers in one batch (settle call + balancing need the rest). */
  maxBatchOfferBytes?: number;
  /** Nullifiers already committed to other in-flight batches; offers using them are skipped. */
  reservedNullifiers?: Iterable<Hex>;
  now?: () => Date;
  newId?: () => string;
}

export interface PlanResult {
  batches: SettlementBatch[];
  skipped: SkippedOffer[];
}

/** Default offer-bytes budget per batch: ~200 KB block usage measured by the presale, minus headroom. */
export const DEFAULT_MAX_BATCH_OFFER_BYTES = 160_000;

const lc = (h: string): Hex => h.trim().toLowerCase().replace(/^0x/, '');

function defaultId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  throw new Error('crypto.randomUUID is unavailable; pass PlanOptions.newId');
}

export function explainPlan(
  req: SettlementRequest,
  offers: readonly DecodedOffer[],
  live: ReadonlyMap<Hex, OfferLiveness>,
  terms: CampaignTerms,
  opts: PlanOptions = {},
): PlanResult {
  if (!(live instanceof Map)) {
    throw new TypeError('planBatches(req, offers, live, terms): `live` must be a Map<offerId, OfferLiveness>. For a LivenessSource use createSettlementEngine().');
  }
  if (lc(req.campaignId) !== lc(terms.campaignId)) throw new Error('Settlement request and terms are for different campaigns.');
  const cap = Math.min(req.maxOffersPerTx, opts.maxOffersPerTx ?? Number.POSITIVE_INFINITY);
  if (!Number.isInteger(cap) || cap < 1) throw new Error('maxOffersPerTx must be a positive integer.');
  const byteBudget = opts.maxBatchOfferBytes ?? DEFAULT_MAX_BATCH_OFFER_BYTES;
  const now = opts.now ?? (() => new Date());
  const newId = opts.newId ?? defaultId;

  const allocColor = lc(terms.allocation.color);
  const fundColor = lc(terms.fundingColor);
  const num = terms.priceNumerator;
  const den = terms.priceDenominator;
  if (num <= 0n || den <= 0n) throw new Error('Campaign price must be positive.');

  const requested = new Set(req.offerIds.map(lc));
  const liveById = new Map<Hex, OfferLiveness>();
  for (const [k, v] of live) liveById.set(lc(k), v);

  // Candidate order = request order (the caller's priority), then any offers not named are NOT_REQUESTED.
  const byId = new Map<Hex, DecodedOffer[]>();
  for (const o of offers) {
    const id = lc(o.offerId);
    const list = byId.get(id) ?? [];
    list.push(o);
    byId.set(id, list);
  }

  const skipped: SkippedOffer[] = [];
  for (const o of offers) if (!requested.has(lc(o.offerId))) skipped.push({ offerId: lc(o.offerId), reason: 'NOT_REQUESTED' });

  const used = new Set<Hex>([...(opts.reservedNullifiers ?? [])].map(lc));
  const seen = new Set<Hex>();
  let funding = opts.settled?.funding ?? 0n;
  let allocation = opts.settled?.allocation ?? 0n;
  const selected: { offer: DecodedOffer; give: bigint; want: bigint }[] = [];

  const orderedIds: Hex[] = [];
  for (const id of req.offerIds.map(lc)) if (!orderedIds.includes(id)) orderedIds.push(id);

  for (const id of orderedIds) {
    const copies = byId.get(id);
    if (!copies) continue; // requested but not supplied: nothing to settle
    for (let i = 0; i < copies.length; i++) {
      const o = copies[i]!;
      const skip = (reason: SkipReason, detail?: string) => skipped.push({ offerId: id, reason, ...(detail ? { detail } : {}) });
      if (seen.has(id)) {
        skip('DUPLICATE_OFFER');
        continue;
      }
      seen.add(id);

      const l = liveById.get(id);
      if (!l || l.status !== 'LIVE') {
        skip('NOT_LIVE', l ? l.status : 'no liveness record');
        continue;
      }
      if (o.network !== terms.network) {
        skip('WRONG_NETWORK', o.network);
        continue;
      }
      const want = o.wants.length === 1 ? o.wants[0]! : null;
      if (!want || want.type !== 'SHIELDED' || lc(want.token) !== allocColor || want.amount <= 0n) {
        skip('WRONG_WANT');
        continue;
      }
      const give = o.gives.length === 1 ? o.gives[0]! : null;
      if (!give || give.type !== 'SHIELDED' || lc(give.token) !== fundColor || give.amount <= 0n) {
        skip('WRONG_GIVE');
        continue;
      }
      if (give.amount * den !== want.amount * num) {
        skip('WRONG_PRICE', `${give.amount} for ${want.amount}`);
        continue;
      }
      if (give.amount < terms.minPledge) {
        skip('BELOW_MIN_PLEDGE');
        continue;
      }
      if (give.amount > terms.maxPledge) {
        skip('ABOVE_MAX_PLEDGE');
        continue;
      }
      const nulls = o.inputs.map((x) => lc(x.nullifier)).filter((n) => n.length > 0);
      if (nulls.length === 0) {
        skip('NO_BACKING_INPUT');
        continue;
      }
      const clash = nulls.find((n) => used.has(n));
      if (clash) {
        skip('SHARED_NULLIFIER', clash);
        continue;
      }
      if (funding + give.amount > terms.targetFunding) {
        skip('EXCEEDS_TARGET');
        continue;
      }
      if (allocation + want.amount > terms.allocation.maxSupply) {
        skip('EXCEEDS_ALLOCATION');
        continue;
      }
      if (o.sizeBytes > byteBudget) {
        skip('TOO_LARGE', `${o.sizeBytes} bytes`);
        continue;
      }
      for (const n of nulls) used.add(n);
      funding += give.amount;
      allocation += want.amount;
      selected.push({ offer: o, give: give.amount, want: want.amount });
    }
  }

  const batches: SettlementBatch[] = [];
  let cur: typeof selected = [];
  let curBytes = 0;
  const flush = () => {
    if (cur.length === 0) return;
    batches.push({
      id: newId(),
      campaignId: lc(terms.campaignId),
      batchNumber: batches.length + 1,
      offerIds: cur.map((s) => lc(s.offer.offerId)),
      totalFunding: cur.reduce((a, s) => a + s.give, 0n),
      totalAllocation: cur.reduce((a, s) => a + s.want, 0n),
      status: 'PLANNED',
      tx: null,
      createdAt: now().toISOString(),
    });
    cur = [];
    curBytes = 0;
  };
  for (const s of selected) {
    if (cur.length >= cap || curBytes + s.offer.sizeBytes > byteBudget) flush();
    cur.push(s);
    curBytes += s.offer.sizeBytes;
  }
  flush();
  return { batches, skipped };
}

/**
 * PURE. Plans settlement batches for one campaign. See the header for the rules.
 * Totals per batch satisfy the registry's own checks (exact price, cap, target).
 */
export function planBatches(
  req: SettlementRequest,
  offers: readonly DecodedOffer[],
  live: ReadonlyMap<Hex, OfferLiveness>,
  terms: CampaignTerms,
  opts: PlanOptions | number = {},
): SettlementBatch[] {
  const o = typeof opts === 'number' ? { maxOffersPerTx: opts } : opts;
  return explainPlan(req, offers, live, terms, o).batches;
}
