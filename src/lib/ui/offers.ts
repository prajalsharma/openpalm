// Typed facade for the Offer File pledge model (docs/AGENT_OWNERSHIP.md seams).
//
// 1. HTTP reads from the shared offer service (MIP-0006 shape) and the pledge summary.
//    A 404 / 501 / network failure becomes an honest `unavailable` state; nothing is invented.
// 2. Wallet operations on the browser ChainAdapter. The frozen ChainAdapter type does not yet
//    declare the offer methods, so we detect them at runtime by name and fail with
//    "not available yet" until Agent 1 ships them. No fabricated offers, tx ids or success.
import type { ChainAdapter, ChainError, Hex, NetworkId, OnStage, Result, TxRef } from '@/lib/chain/types';
import type { CampaignPledgeSummary, CampaignTerms, OfferLeg, OfferStatus, PledgeReceipt } from '@/types/offers';
import { apiFetch } from './api';
import { toBigInt } from './format';

/** Offer service (MIP-0006). Same base the browser adapter uses (NEXT_PUBLIC_OFFERS_API_URL, default same origin). */
export const OFFERS_PATH = `${(process.env.NEXT_PUBLIC_OFFERS_API_URL ?? '').replace(/\/$/, '')}/v1/offers`;
export const pledgeSummaryPath = (campaignId: string) => `/api/campaigns/${encodeURIComponent(campaignId)}/pledge-summary`;

export const HEX64 = /^[0-9a-f]{64}$/;

// ───────── Read models (bigints restored) ─────────

export interface OfferView {
  offerId: Hex;
  bech32: string | null;
  campaignId: string | null;
  status: OfferStatus;
  statusReason: string | null;
  gives: OfferLeg[];
  wants: OfferLeg[];
  inputNullifiers: Hex[];
  firstSeenAt: string;
  checkedAt: string | null;
  checkedAtBlock: number | null;
  /** Measured from chain state by the service (root recency vs global TTL). Null = not measured. */
  expiresAt: string | null;
  spentNullifier: Hex | null;
  spendingTxHash: Hex | null;
  settledTxHash: Hex | null;
  overlappingOfferIds: Hex[];
  network: string | null;
  sizeBytes: number | null;
}

export interface PledgeSummaryView extends CampaignPledgeSummary {
  /** 'registry' = settled read from chain; 'unavailable' = reader down (settled is NOT a real zero). */
  settledSource: 'registry' | 'unavailable';
  settledObservedAtBlock: number | null;
  computedAt: string | null;
}

export type Unavailable = { kind: 'unavailable'; message: string } | { kind: 'error'; message: string } | { kind: 'not-found'; message: string };
export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: Unavailable };

type Json = Record<string, unknown>;

function leg(raw: unknown): OfferLeg {
  const j = (raw ?? {}) as Json;
  return { token: String(j.token ?? ''), amount: toBigInt(j.amount as string), type: j.type === 'UNSHIELDED' ? 'UNSHIELDED' : 'SHIELDED' };
}

const STATUSES: OfferStatus[] = ['RECEIVED', 'DECODING', 'VERIFYING', 'ROOT_PENDING', 'LIVE', 'SETTLEMENT_PENDING', 'SETTLED', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED'];

export function parseOffer(raw: unknown): OfferView | null {
  const j = (raw ?? {}) as Json;
  const offerId = typeof j.offerId === 'string' ? j.offerId.toLowerCase() : '';
  if (!HEX64.test(offerId)) return null;
  const computed = (j.computed ?? {}) as Json;
  const live = (j.liveness ?? {}) as Json;
  const statusRaw = String(j.status ?? live.status ?? '');
  const status = (STATUSES as string[]).includes(statusRaw) ? (statusRaw as OfferStatus) : 'RECEIVED';
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    offerId,
    bech32: str(j.offerBech32),
    campaignId: str(j.campaignId),
    status,
    statusReason: str(j.statusReason) ?? str(live.reason),
    gives: Array.isArray(computed.gives) ? computed.gives.map(leg) : [],
    wants: Array.isArray(computed.wants) ? computed.wants.map(leg) : [],
    inputNullifiers: Array.isArray(computed.inputNullifiers) ? (computed.inputNullifiers as unknown[]).map(String) : [],
    firstSeenAt: String(computed.firstSeenAt ?? ''),
    checkedAt: str(live.checkedAt),
    checkedAtBlock: num(live.checkedAtBlock),
    expiresAt: str(live.expiresAt) ?? str(computed.expiresAt),
    spentNullifier: str(live.spentNullifier),
    spendingTxHash: str(live.spendingTxHash),
    settledTxHash: str(j.settledTxHash),
    overlappingOfferIds: Array.isArray(j.overlappingOfferIds) ? (j.overlappingOfferIds as unknown[]).map(String) : [],
    network: str(j.network),
    sizeBytes: num(j.sizeBytes),
  };
}

export function parseSummary(raw: unknown): PledgeSummaryView | null {
  const j = (raw ?? {}) as Json;
  if (j.grossPledged === undefined || j.uniqueBacking === undefined) return null;
  return {
    campaignId: String(j.campaignId ?? ''),
    grossPledged: toBigInt(j.grossPledged as string),
    uniqueBacking: toBigInt(j.uniqueBacking as string),
    overlapping: toBigInt(j.overlapping as string),
    settled: toBigInt(j.settled as string),
    liveOfferCount: Number(j.liveOfferCount ?? 0),
    settledOfferCount: Number(j.settledOfferCount ?? 0),
    consumedOfferCount: Number(j.consumedOfferCount ?? 0),
    expiredOfferCount: Number(j.expiredOfferCount ?? 0),
    targetFunding: toBigInt(j.targetFunding as string),
    lockedOnChain: Boolean(j.lockedOnChain),
    settledSource: j.settledSource === 'registry' ? 'registry' : 'unavailable',
    settledObservedAtBlock: j.settledObservedAtBlock === null || j.settledObservedAtBlock === undefined ? null : Number(j.settledObservedAtBlock),
    computedAt: typeof j.computedAt === 'string' ? j.computedAt : null,
  };
}

function reasonFor(status: number, message: string): Unavailable {
  if (status === 404 || status === 405 || status === 501) return { kind: 'unavailable', message: 'The shared offer board is not running yet.' };
  if (status === 0) return { kind: 'error', message };
  if (status === 503) return { kind: 'unavailable', message: 'The offer board is temporarily unavailable. Retry in a moment.' };
  return { kind: 'error', message };
}

export async function fetchOffers(q: { campaignId?: string; status?: string; cursor?: string } = {}): Promise<Loaded<{ offers: OfferView[]; nextCursor: string | null }>> {
  const p = new URLSearchParams();
  if (q.campaignId) p.set('campaignId', q.campaignId);
  if (q.status) p.set('status', q.status);
  if (q.cursor) p.set('cursor', q.cursor);
  const r = await apiFetch<unknown>(`${OFFERS_PATH}${p.size ? `?${p.toString()}` : ''}`, { cache: 'no-store' });
  if (!r.ok) return { ok: false, reason: reasonFor(r.error.status, r.error.message) };
  const body = r.data as Json | unknown[];
  const list = Array.isArray(body) ? body : ((body as Json).offers ?? (body as Json).items ?? []);
  const offers = (Array.isArray(list) ? list : []).map(parseOffer).filter((o): o is OfferView => o !== null);
  const next = Array.isArray(body) ? null : ((body as Json).nextCursor ?? (body as Json).cursor ?? null);
  return { ok: true, value: { offers, nextCursor: typeof next === 'string' && next ? next : null } };
}

export async function fetchOffer(offerId: string): Promise<Loaded<OfferView>> {
  const r = await apiFetch<unknown>(`${OFFERS_PATH}/${encodeURIComponent(offerId)}`, { cache: 'no-store' });
  if (!r.ok) {
    // A 404 here is ambiguous: the service may be missing, or the offer may not exist.
    if (r.error.status === 404 && r.error.code !== 'HTTP_404') return { ok: false, reason: { kind: 'not-found', message: 'No pledge with this ID is on the offer board.' } };
    return { ok: false, reason: reasonFor(r.error.status, r.error.message) };
  }
  const body = r.data as Json;
  const o = parseOffer(body.offer ?? body);
  return o ? { ok: true, value: o } : { ok: false, reason: { kind: 'error', message: 'The offer board returned a pledge we could not read.' } };
}

export async function fetchPledgeSummary(campaignId: string): Promise<Loaded<PledgeSummaryView>> {
  const r = await apiFetch<unknown>(pledgeSummaryPath(campaignId), { cache: 'no-store' });
  if (!r.ok) return { ok: false, reason: reasonFor(r.error.status, r.error.message) };
  const s = parseSummary((r.data as Json).summary ?? r.data);
  return s ? { ok: true, value: s } : { ok: false, reason: { kind: 'error', message: 'The pledge summary could not be read.' } };
}

// ───────── Wallet facade over ChainAdapter (names from docs/AGENT_OWNERSHIP.md) ─────────

export interface BuiltPledge {
  bech32: string;
  receipt: PledgeReceipt;
}

/**
 * Offer methods on the browser adapter (src/lib/chain/adapter.ts, Agent 1), typed to the shipped
 * signatures. The frozen ChainAdapter interface does not declare them yet, so each is optional and
 * detected at runtime.
 */
interface OfferCapableAdapter {
  buildPledgeOffer?: (args: { terms: CampaignTerms; giveAmount: bigint; wantAmount: bigint; campaignSlug?: string }, onStage?: OnStage) => Promise<Result<BuiltPledge>>;
  publishOffer?: (bech32: string) => Promise<Result<{ offerId: Hex; status: OfferStatus; statusReason: string | null }>>;
  listPledgeReceipts?: () => Promise<PledgeReceipt[]>;
  /** Self-transfers the wallet's whole balance of the pledge's funding token: ends every pledge on it. Pays a network fee. */
  cancelByRespend?: (nullifier: Hex, onStage?: OnStage) => Promise<Result<{ txId: Hex; respentAmount: bigint; color: Hex }>>;
  cancelAllocation?: (args: { terms: CampaignTerms; alloc: bigint }, onStage?: OnStage) => Promise<Result<TxRef>>;
  readOfferStatus?: (offerId: Hex) => Promise<Result<{ offerId: Hex; status: OfferStatus; statusReason: string | null }>>;
}

export type OfferMethod = keyof OfferCapableAdapter;

export const NOT_AVAILABLE: ChainError = { code: 'UNKNOWN', message: 'Pledging from this browser is not available yet.' };

function offerApi(adapter: ChainAdapter): OfferCapableAdapter {
  return adapter as unknown as OfferCapableAdapter;
}

export function supportsOffers(adapter: ChainAdapter, ...methods: OfferMethod[]): boolean {
  const a = offerApi(adapter);
  return methods.every((m) => typeof a[m] === 'function');
}

async function call<T>(adapter: ChainAdapter, m: OfferMethod, run: (a: Required<OfferCapableAdapter>) => Promise<Result<T>>): Promise<Result<T>> {
  if (!supportsOffers(adapter, m)) return { ok: false, error: NOT_AVAILABLE };
  try {
    return await run(offerApi(adapter) as Required<OfferCapableAdapter>);
  } catch (e) {
    return { ok: false, error: { code: 'UNKNOWN', message: 'Something went wrong in the wallet. Nothing was sent.', detail: e instanceof Error ? e.message : String(e) } };
  }
}

export const offers = {
  buildPledgeOffer: (a: ChainAdapter, args: { terms: CampaignTerms; giveAmount: bigint; wantAmount: bigint; campaignSlug?: string }, onStage?: OnStage) =>
    call(a, 'buildPledgeOffer', (x) => x.buildPledgeOffer(args, onStage)),
  publishOffer: (a: ChainAdapter, bech32: string) => call(a, 'publishOffer', (x) => x.publishOffer(bech32)),
  cancelByRespend: (a: ChainAdapter, nullifier: Hex, onStage?: OnStage) => call(a, 'cancelByRespend', (x) => x.cancelByRespend(nullifier, onStage)),
  cancelAllocation: (a: ChainAdapter, args: { terms: CampaignTerms; alloc: bigint }, onStage?: OnStage) => call(a, 'cancelAllocation', (x) => x.cancelAllocation(args, onStage)),
  readOfferStatus: (a: ChainAdapter, offerId: Hex) => call(a, 'readOfferStatus', (x) => x.readOfferStatus(offerId)),
  async listPledgeReceipts(a: ChainAdapter): Promise<Result<PledgeReceipt[]>> {
    return call(a, 'listPledgeReceipts', async (x) => ({ ok: true, value: await x.listPledgeReceipts() }));
  },
};

// ───────── Pure helpers ─────────

/** Allocation units for a tUSD amount: floor(give × den / num). Price = funding base units per allocation unit. */
export function allocationFor(give: bigint, terms: Pick<CampaignTerms, 'priceNumerator' | 'priceDenominator'>): bigint {
  if (terms.priceNumerator <= 0n || terms.priceDenominator <= 0n || give <= 0n) return 0n;
  return (give * terms.priceDenominator) / terms.priceNumerator;
}

/** The exact tUSD needed for `units` (so the pledge has no rounding remainder). */
export function fundingFor(units: bigint, terms: Pick<CampaignTerms, 'priceNumerator' | 'priceDenominator'>): bigint {
  if (terms.priceDenominator <= 0n) return 0n;
  return (units * terms.priceNumerator) / terms.priceDenominator;
}

/** Receipts that share a backing coin with `r` but target another campaign. */
export function siblingPledges(r: PledgeReceipt, all: PledgeReceipt[]): PledgeReceipt[] {
  const mine = new Set(r.inputNullifiers);
  return all.filter((o) => o.offerId !== r.offerId && o.campaignId !== r.campaignId && o.inputNullifiers.some((n) => mine.has(n)));
}

export function isOpenStatus(s: OfferStatus): boolean {
  return s === 'ROOT_PENDING' || s === 'LIVE' || s === 'SETTLEMENT_PENDING';
}

export const NETWORK_NAME: Record<NetworkId | string, string> = { undeployed: 'Local test network', preview: 'Preview test network', preprod: 'Pre-production test network' };
