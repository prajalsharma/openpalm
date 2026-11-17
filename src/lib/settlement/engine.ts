// Settlement engine SEAM (docs/AGENT_OWNERSHIP.md), Agent 2.
//
//   planBatches(req, offers, live: Map<offerId, OfferLiveness>, terms, opts?) → SettlementBatch[]   PURE
//   explainPlan(...)                                                          → { batches, skipped }
//   executeBatch(batch, deps)                                                 → SettlementBatch      NODE (NOT RUN)
//   createSettlementEngine(deps)  → the object shape src/lib/offer-indexer/seams.ts expects
//                                   (planBatches(req, offers, LivenessSource), executeBatch(batch)).
import type { Hex, Result } from '@/lib/chain/types';
import type { CampaignTerms, DecodedOffer, OfferLiveness, SettlementBatch, SettlementRequest } from '@/types/offers';
import { executeBatch, type ExecuteDeps } from './execute';
import { explainPlan, type PlanOptions } from './plan';

export { planBatches, explainPlan, DEFAULT_MAX_BATCH_OFFER_BYTES } from './plan';
export type { PlanOptions, PlanResult, SkipReason, SkippedOffer } from './plan';
export { executeBatch, checkNetZero, preconditions, SettlementAbort, DEFAULT_MAX_TX_BYTES } from './execute';
export type { ExecuteDeps } from './execute';

/** The subset of the offer-indexer LivenessSource the engine uses (structural; no import of Agent 3 code). */
export interface NullifierLiveness {
  checkNullifiers(nullifiers: readonly Hex[]): Promise<Map<Hex, { spent: boolean; known: boolean; txHash?: Hex }>>;
  isRootRecent(root: string, now?: number): Promise<boolean>;
}

/**
 * Derive per-offer liveness straight from chain evidence (fail closed):
 * any input nullifier spent ⇒ CONSUMED; unknown ⇒ not LIVE; any cited root
 * no longer recent ⇒ EXPIRED (stale root); otherwise LIVE.
 */
export async function livenessFromChain(offers: readonly DecodedOffer[], src: NullifierLiveness, now = new Date()): Promise<Map<Hex, OfferLiveness>> {
  const all = [...new Set(offers.flatMap((o) => o.inputs.map((i) => i.nullifier.toLowerCase())))];
  const spent = all.length ? await src.checkNullifiers(all) : new Map();
  const out = new Map<Hex, OfferLiveness>();
  for (const o of offers) {
    const base = { checkedAtBlock: null, checkedAt: now.toISOString(), expiresAt: null };
    let l: OfferLiveness = { ...base, status: 'LIVE' };
    for (const i of o.inputs) {
      const n = spent.get(i.nullifier.toLowerCase());
      if (!n || !n.known) {
        l = { ...base, status: 'ROOT_PENDING', reason: 'nullifier status unknown' };
        break;
      }
      if (n.spent) {
        l = { ...base, status: 'CONSUMED', spentNullifier: i.nullifier.toLowerCase(), ...(n.txHash ? { spendingTxHash: n.txHash } : {}) };
        break;
      }
    }
    if (l.status === 'LIVE') {
      for (const i of o.inputs) {
        if (i.root && !(await src.isRootRecent(i.root, now.getTime()))) {
          l = { ...base, status: 'EXPIRED', reason: 'stale root' };
          break;
        }
      }
    }
    out.set(o.offerId.toLowerCase(), l);
  }
  return out;
}

export interface EngineDeps {
  /** Terms + settled totals for a campaign (e.g. read-registry). */
  loadCampaign(campaignId: Hex): Promise<Result<{ terms: CampaignTerms; settled: { funding: bigint; allocation: bigint } }>>;
  /** Execution deps for a planned batch (wallet, providers, offer bytes). */
  executionDeps(batch: SettlementBatch): Promise<ExecuteDeps>;
  plan?: Omit<PlanOptions, 'settled'>;
}

/** Engine object in the shape the offer-indexer seam registers (registerSettlementEngine). */
export function createSettlementEngine(deps: EngineDeps) {
  return {
    async planBatches(req: SettlementRequest, offers: DecodedOffer[], live: NullifierLiveness): Promise<SettlementBatch[]> {
      const c = await deps.loadCampaign(req.campaignId);
      if (!c.ok) throw new Error(c.error.message);
      const liveness = await livenessFromChain(offers, live);
      return explainPlan(req, offers, liveness, c.value.terms, { ...deps.plan, settled: c.value.settled }).batches;
    },
    async executeBatch(batch: SettlementBatch): Promise<SettlementBatch> {
      return executeBatch(batch, await deps.executionDeps(batch));
    },
  };
}
