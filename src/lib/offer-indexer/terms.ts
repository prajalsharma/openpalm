// Campaign terms (src/types/offers.ts CampaignTerms) from campaign rows, and
// the rule that decides whether a decoded offer is a valid pledge for them.
//
// Association rule (docs/AGENT_OWNERSHIP.md): an offer belongs to a campaign
// ONLY because it wants that campaign's allocation colour. Nothing the maker
// says (no campaign id, no slug, no metadata) is consulted.
import type { Hex, NetworkId } from '@/lib/chain/types';
import type { CampaignTerms, OfferLeg } from '@/types/offers';
import type { DecodedOfferDetails } from './codec';

/** Columns needed to build terms (subset of campaigns). */
export interface CampaignTermsRow {
  id: string;
  slug: string;
  chain_campaign_id: string;
  network: string;
  app_status: string;
  deadline: string;
  target_amount: string;
  metadata_hash: string | null;
  funding_color: string | null;
  allocation_color: string | null;
  allocation_symbol: string | null;
  price_num: string;
  price_den: string;
  target_funding: string | null;
  min_pledge: string;
  max_pledge: string | null;
  self_serve_threshold: string;
  registry_address: string | null;
}

export const CAMPAIGN_TERMS_COLUMNS =
  'id,slug,chain_campaign_id,network,app_status,deadline,target_amount,metadata_hash,funding_color,allocation_color,' +
  'allocation_symbol,price_num,price_den,target_funding,min_pledge,max_pledge,self_serve_threshold,registry_address';

export function allocationSymbolFor(slug: string): string {
  const base = slug.replace(/-[0-9a-f]{6}$/, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 12);
  return `OP-${base || 'CAMPAIGN'}`;
}

function toNetwork(n: string): NetworkId {
  return n === 'preview' || n === 'preprod' ? n : 'undeployed';
}

/** Terms are only defined for a campaign that has been registered on the registry. */
export function termsFromRow(r: CampaignTermsRow): CampaignTerms | null {
  if (!r.registry_address || !r.allocation_color || !r.funding_color) return null;
  const target = BigInt(r.target_funding ?? r.target_amount);
  return {
    campaignId: r.chain_campaign_id,
    registryAddress: r.registry_address,
    network: toNetwork(r.network),
    fundingColor: r.funding_color,
    allocation: {
      campaignId: r.chain_campaign_id,
      color: r.allocation_color,
      symbol: r.allocation_symbol ?? allocationSymbolFor(r.slug),
      decimals: 0,
      maxSupply: maxAllocationFor(target, BigInt(r.price_num), BigInt(r.price_den)),
    },
    priceNumerator: BigInt(r.price_num),
    priceDenominator: BigInt(r.price_den),
    targetFunding: target,
    minPledge: BigInt(r.min_pledge),
    maxPledge: r.max_pledge ? BigInt(r.max_pledge) : target,
    selfServeThreshold: BigInt(r.self_serve_threshold),
    deadline: Math.floor(Date.parse(r.deadline) / 1000),
    metadataCommitment: r.metadata_hash ?? '',
  };
}

/** Allocation units that `funding` buys at price num/den (floor). */
export function allocationFor(funding: bigint, num: bigint, den: bigint): bigint {
  return (funding * den) / num;
}

/** Smallest cap that can reach the target (registry asserts maxAlloc·num ≥ target·den): ceil(target·den/num). */
export function maxAllocationFor(target: bigint, num: bigint, den: bigint): bigint {
  return (target * den + num - 1n) / num;
}

export type TermsCheck =
  | { ok: true; give: OfferLeg; want: OfferLeg }
  | { ok: false; reason: TermsRejectReason; detail: string };

export type TermsRejectReason =
  | 'wrong_network'
  | 'campaign_not_live'
  | 'extra_wants'
  | 'no_give'
  | 'extra_gives'
  | 'wrong_funding_token'
  | 'unshielded_leg'
  | 'price_mismatch'
  | 'below_min_pledge'
  | 'above_max_pledge'
  | 'deadline_passed'
  | 'intent_ttl_passed';

/**
 * Does `decoded` form a valid pledge for `terms`? Exactly one want (the
 * allocation colour), exactly one give (the funding colour), exact price ratio,
 * pledge bounds, campaign deadline.
 */
export function validateOfferAgainstTerms(
  decoded: Pick<DecodedOfferDetails, 'gives' | 'wants' | 'network' | 'intentTtl'>,
  terms: CampaignTerms,
  opts: { campaignAppStatus?: string; now?: number } = {},
): TermsCheck {
  const now = opts.now ?? Date.now();
  if (decoded.network !== terms.network) return fail('wrong_network', `offer network ${decoded.network}, campaign ${terms.network}`);
  if (opts.campaignAppStatus && opts.campaignAppStatus !== 'live') return fail('campaign_not_live', `campaign is ${opts.campaignAppStatus}`);
  const wants = decoded.wants.filter((w) => w.token === terms.allocation.color);
  const want = wants[0];
  if (!want || decoded.wants.length !== 1) return fail('extra_wants', `expected exactly one want (${terms.allocation.symbol}), got ${decoded.wants.length}`);
  if (want.type !== 'SHIELDED') return fail('unshielded_leg', 'allocation tokens are shielded');
  if (decoded.gives.length === 0) return fail('no_give', 'offer gives nothing');
  if (decoded.gives.length !== 1) return fail('extra_gives', `expected exactly one give, got ${decoded.gives.length}`);
  const give = decoded.gives[0]!;
  if (give.token !== terms.fundingColor) return fail('wrong_funding_token', `gives ${give.token.slice(0, 12)}…, campaign funds in ${terms.fundingColor.slice(0, 12)}…`);
  if (give.type !== 'SHIELDED') return fail('unshielded_leg', 'funding token is shielded');
  // price: give / want == num / den  ⇔  give * den == want * num (exact, no rounding)
  if (give.amount * terms.priceDenominator !== want.amount * terms.priceNumerator) {
    return fail('price_mismatch', `give ${give.amount} for ${want.amount} units; campaign price ${terms.priceNumerator}/${terms.priceDenominator}`);
  }
  if (give.amount < terms.minPledge) return fail('below_min_pledge', `min pledge ${terms.minPledge}`);
  if (give.amount > terms.maxPledge) return fail('above_max_pledge', `max pledge ${terms.maxPledge}`);
  if (terms.deadline * 1000 <= now) return fail('deadline_passed', `campaign deadline ${new Date(terms.deadline * 1000).toISOString()}`);
  if (decoded.intentTtl && Date.parse(decoded.intentTtl) <= now) return fail('intent_ttl_passed', `intent ttl ${decoded.intentTtl}`);
  return { ok: true, give, want };
}

function fail(reason: TermsRejectReason, detail: string): TermsCheck {
  return { ok: false, reason, detail };
}

/** Which registered campaign does a decoded offer target? Match on wants[].token only. */
export function matchCampaign<T extends { allocation_color: string | null }>(wants: readonly OfferLeg[], campaigns: readonly T[]): T | null {
  const colours = new Set(wants.map((w) => w.token.toLowerCase()));
  const hits = campaigns.filter((c) => c.allocation_color && colours.has(c.allocation_color.toLowerCase()));
  return hits.length === 1 ? hits[0]! : null;
}

export const isHex32 = (s: unknown): s is Hex => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
