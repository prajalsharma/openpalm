// CampaignPledgeSummary (src/types/offers.ts).
//
//   grossPledged   Σ funding given by every open offer (ROOT_PENDING / LIVE /
//                  SETTLEMENT_PENDING) wanting this campaign's token. Demand,
//                  not money: it double counts a coin offered twice.
//   uniqueBacking  The most that can actually land: offers that share a
//                  nullifier (same backing coin) are mutually exclusive, so we
//                  take the maximum-weight set of offers with pairwise
//                  disjoint nullifiers (exact for components ≤ 20 offers,
//                  greedy lower bound beyond). A coin is never counted twice.
//   overlapping    The part of uniqueBacking whose nullifiers ALSO back open
//                  offers of OTHER campaigns: that money may land elsewhere.
//                  Each campaign shows its own figure; the same coin is never
//                  added into two campaigns' "unique" totals as if it were two
//                  coins — it is flagged as overlapping in both.
//   settled        Read from the registry (Agent 2's reader) — never from the
//                  database. Unavailable reader ⇒ settledSource 'unavailable'
//                  and settled = 0 with an explicit flag, never a DB guess.
import type { Hex } from '@/lib/chain/types';
import type { CampaignPledgeSummary, OfferStatus } from '@/types/offers';
import type { RegistryReader } from './seams';
import { OPEN_STATUSES } from './state-machine';
import type { OfferInputRow, OfferRow, OfferStore } from './store';
import { termsFromRow } from './terms';

export interface WeightedOffer {
  offerId: Hex;
  amount: bigint;
  nullifiers: Hex[];
}

const EXACT_LIMIT = 20;

/** Connected components of offers linked by shared nullifiers. */
export function components(offers: readonly WeightedOffer[]): WeightedOffer[][] {
  const parent = offers.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const owner = new Map<Hex, number>();
  offers.forEach((o, i) => {
    for (const n of o.nullifiers) {
      const j = owner.get(n);
      if (j === undefined) owner.set(n, i);
      else parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, WeightedOffer[]>();
  offers.forEach((o, i) => {
    const r = find(i);
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(o);
  });
  return [...groups.values()];
}

function disjoint(a: WeightedOffer, b: WeightedOffer): boolean {
  const s = new Set(a.nullifiers);
  return !b.nullifiers.some((n) => s.has(n));
}

/** Max-weight set of offers with pairwise disjoint nullifiers. Deterministic. */
export function maxDisjointSet(offers: readonly WeightedOffer[]): WeightedOffer[] {
  const out: WeightedOffer[] = [];
  for (const comp of components(offers)) {
    if (comp.length === 1) {
      out.push(comp[0]!);
      continue;
    }
    const sorted = [...comp].sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : a.offerId < b.offerId ? -1 : 1));
    if (sorted.length <= EXACT_LIMIT) {
      let best: WeightedOffer[] = [];
      let bestW = -1n;
      const pick: WeightedOffer[] = [];
      const rec = (i: number, w: bigint, remaining: bigint) => {
        if (w + remaining <= bestW) return; // bound
        if (i === sorted.length) {
          if (w > bestW) {
            bestW = w;
            best = [...pick];
          }
          return;
        }
        const o = sorted[i]!;
        if (pick.every((p) => disjoint(p, o))) {
          pick.push(o);
          rec(i + 1, w + o.amount, remaining - o.amount);
          pick.pop();
        }
        rec(i + 1, w, remaining - o.amount);
      };
      rec(0, 0n, sorted.reduce((a, o) => a + o.amount, 0n));
      out.push(...best);
    } else {
      const chosen: WeightedOffer[] = [];
      for (const o of sorted) if (chosen.every((p) => disjoint(p, o))) chosen.push(o);
      out.push(...chosen);
    }
  }
  return out;
}

export interface PledgeMath {
  grossPledged: bigint;
  uniqueBacking: bigint;
  overlapping: bigint;
  uniqueOfferIds: Hex[];
}

/** Pure overlap math. `own` = this campaign's open offers; `otherNullifiers` = nullifiers of other campaigns' open offers. */
export function pledgeMath(own: readonly WeightedOffer[], otherNullifiers: ReadonlySet<Hex>): PledgeMath {
  const grossPledged = own.reduce((a, o) => a + o.amount, 0n);
  const set = maxDisjointSet(own);
  const uniqueBacking = set.reduce((a, o) => a + o.amount, 0n);
  const overlapping = set.filter((o) => o.nullifiers.some((n) => otherNullifiers.has(n))).reduce((a, o) => a + o.amount, 0n);
  return { grossPledged, uniqueBacking, overlapping, uniqueOfferIds: set.map((o) => o.offerId).sort() };
}

export function weighted(offers: readonly OfferRow[], inputs: readonly OfferInputRow[]): WeightedOffer[] {
  const byOffer = new Map<Hex, Hex[]>();
  for (const i of inputs) (byOffer.get(i.offer_id) ?? byOffer.set(i.offer_id, []).get(i.offer_id)!).push(i.nullifier);
  return offers.map((o) => ({
    offerId: o.offer_id,
    amount: o.gives.reduce((a, g) => a + BigInt(g.amount), 0n),
    nullifiers: [...new Set(byOffer.get(o.offer_id) ?? [])],
  }));
}

export interface CampaignPledgeSummaryView extends CampaignPledgeSummary {
  settledSource: 'registry' | 'unavailable';
  settledObservedAtBlock: number | null;
  /** Σ funding recorded by CONFIRMED batches in our DB — informational, never used as `settled`. */
  settledRecordedByService: bigint;
  pendingSettlementOfferCount: number;
  rootPendingOfferCount: number;
  computedAt: string;
}

export async function campaignPledgeSummary(
  store: OfferStore,
  campaignId: string,
  reader: RegistryReader | null,
  now = Date.now(),
): Promise<CampaignPledgeSummaryView | null> {
  const campaign = await store.campaignTerms(campaignId);
  if (!campaign) return null;
  const terms = termsFromRow(campaign);

  const all = await store.offersForCampaign(campaignId);
  const open = all.filter((o) => (OPEN_STATUSES as readonly OfferStatus[]).includes(o.status));
  const ownInputs = await store.inputsFor(open.map((o) => o.offer_id));
  // Other campaigns' open offers that share any of our nullifiers.
  const sharing = await store.inputsByNullifiers([...new Set(ownInputs.map((i) => i.nullifier))]);
  const foreignIds = [...new Set(sharing.map((s) => s.offer_id))].filter((id) => !open.some((o) => o.offer_id === id));
  const foreignOffers = (await store.offersByIds(foreignIds)).filter(
    (o) => o.campaign_id !== campaignId && (OPEN_STATUSES as readonly OfferStatus[]).includes(o.status),
  );
  const foreignSet = new Set(foreignOffers.map((o) => o.offer_id));
  const otherNullifiers = new Set(sharing.filter((s) => foreignSet.has(s.offer_id)).map((s) => s.nullifier));

  const math = pledgeMath(weighted(open, ownInputs), otherNullifiers);

  let settled = 0n;
  let locked = false;
  let settledSource: 'registry' | 'unavailable' = 'unavailable';
  let observed: number | null = null;
  if (reader && campaign.registry_address) {
    const r = await reader.readCampaignChainState(campaign.registry_address, campaign.chain_campaign_id);
    if (r.ok) {
      settled = r.value.settledFunding;
      locked = r.value.locked;
      settledSource = 'registry';
      observed = r.value.observedAtBlock;
    }
  }
  const batches = await store.batchesFor(campaignId);
  const recorded = batches.filter((b) => b.status === 'CONFIRMED').reduce((a, b) => a + BigInt(b.total_funding), 0n);
  const count = (s: OfferStatus) => all.filter((o) => o.status === s).length;

  return {
    campaignId: campaign.chain_campaign_id,
    grossPledged: math.grossPledged,
    uniqueBacking: math.uniqueBacking,
    overlapping: math.overlapping,
    settled,
    liveOfferCount: count('LIVE'),
    settledOfferCount: count('SETTLED'),
    consumedOfferCount: count('CONSUMED'),
    expiredOfferCount: count('EXPIRED'),
    targetFunding: terms?.targetFunding ?? BigInt(campaign.target_funding ?? campaign.target_amount),
    lockedOnChain: locked,
    settledSource,
    settledObservedAtBlock: observed,
    settledRecordedByService: recorded,
    pendingSettlementOfferCount: count('SETTLEMENT_PENDING'),
    rootPendingOfferCount: count('ROOT_PENDING'),
    computedAt: new Date(now).toISOString(),
  };
}
