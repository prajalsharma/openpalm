// Settlement engine: planBatches / explainPlan (pure), livenessFromChain,
// and executeBatch's offline guards. Offers here are synthetic DecodedOffer
// records: the planner only reads the derived fields, never the raw bytes.
// Includes the offer-level attack tests from PRODUCT_BRIEF §11.6: settle with a
// consumed input, same-coin double count across batches, replayed offer,
// stale root.
import { describe, expect, it } from 'vitest';
import type { CampaignTerms, DecodedOffer, OfferLiveness, SettlementBatch, SettlementRequest } from '@/types/offers';
import {
  checkNetZero,
  createSettlementEngine,
  executeBatch,
  explainPlan,
  livenessFromChain,
  planBatches,
  preconditions,
  SettlementAbort,
  type ExecuteDeps,
  type NullifierLiveness,
} from '@/lib/settlement/engine';

const U = 1_000_000n;
const hex = (n: number, tag = 'a') => (tag + n.toString(16)).padStart(64, '0');
const CAMPAIGN = hex(1, 'c');
const ALLOC = hex(2, 'd');
const FUND = hex(3, 'e');
const OTHER = hex(4, 'f');

const terms = (over: Partial<CampaignTerms> = {}): CampaignTerms => ({
  campaignId: CAMPAIGN,
  registryAddress: hex(9, 'b'),
  network: 'preview',
  fundingColor: FUND,
  allocation: { campaignId: CAMPAIGN, color: ALLOC, symbol: 'OP-TEST', decimals: 0, maxSupply: 100n },
  priceNumerator: 2n * U, // 2 tUSD per unit
  priceDenominator: 1n,
  targetFunding: 200n * U,
  minPledge: 2n * U,
  maxPledge: 50n * U,
  selfServeThreshold: 150n * U,
  deadline: 1_900_000_000,
  metadataCommitment: hex(5, '7'),
  ...over,
});

let seq = 0;
interface OfferSpec {
  units?: bigint;
  give?: bigint;
  giveToken?: string;
  wantToken?: string;
  nullifiers?: string[];
  roots?: string[];
  size?: number;
  network?: DecodedOffer['network'];
  extraWant?: boolean;
  extraGive?: boolean;
  id?: string;
}
function offer(s: OfferSpec = {}): DecodedOffer {
  seq++;
  const units = s.units ?? 5n;
  const give = s.give ?? units * 2n * U;
  const nulls = s.nullifiers ?? [hex(seq, '9')];
  return {
    offerId: s.id ?? hex(seq, '1'),
    rawBytes: new Uint8Array([seq & 0xff]),
    bech32: `swapoffer1test${seq}`,
    network: s.network ?? 'preview',
    gives: [
      { token: s.giveToken ?? FUND, amount: give, type: 'SHIELDED' },
      ...(s.extraGive ? [{ token: OTHER, amount: 1n, type: 'SHIELDED' as const }] : []),
    ],
    wants: [
      { token: s.wantToken ?? ALLOC, amount: units, type: 'SHIELDED' },
      ...(s.extraWant ? [{ token: OTHER, amount: 1n, type: 'SHIELDED' as const }] : []),
    ],
    inputs: nulls.map((n, i) => ({ nullifier: n, type: 'SHIELDED', root: s.roots?.[i] ?? hex(77, '5') })),
    outputCommitments: [hex(seq, '3')],
    segment: 0,
    sizeBytes: s.size ?? 15_000,
  };
}

const LIVE: OfferLiveness = { status: 'LIVE', checkedAtBlock: 10, checkedAt: '2026-11-17T00:00:00Z', expiresAt: null };
const liveMap = (offers: DecodedOffer[], over: Record<string, OfferLiveness['status']> = {}) =>
  new Map(offers.map((o) => [o.offerId, { ...LIVE, status: over[o.offerId] ?? 'LIVE' }]));

const req = (offers: DecodedOffer[], over: Partial<SettlementRequest> = {}): SettlementRequest => ({
  campaignId: CAMPAIGN,
  requestedBy: 'profile-1',
  offerIds: offers.map((o) => o.offerId),
  maxOffersPerTx: 16,
  ...over,
});

let idn = 0;
const fixed = { now: () => new Date('2026-11-17T12:00:00Z'), newId: () => `batch-${++idn}` };

const plan = (offers: DecodedOffer[], opts: Parameters<typeof explainPlan>[4] = {}, t = terms(), r = req(offers), live = liveMap(offers)) =>
  explainPlan(r, offers, live, t, { ...fixed, ...opts });

const reasons = (p: ReturnType<typeof plan>) => Object.fromEntries(p.skipped.map((s) => [s.offerId, s.reason]));

// ───────────────────────────── selection ─────────────────────────────

describe('planBatches: selection', () => {
  it('selects every valid LIVE offer and totals give/want exactly', () => {
    const os = [offer({ units: 5n }), offer({ units: 10n }), offer({ units: 1n })];
    const p = plan(os);
    expect(p.skipped).toEqual([]);
    expect(p.batches).toHaveLength(1);
    const b = p.batches[0]!;
    expect(b.offerIds).toEqual(os.map((o) => o.offerId));
    expect(b.totalAllocation).toBe(16n);
    expect(b.totalFunding).toBe(32n * U);
    expect(b).toMatchObject({ campaignId: CAMPAIGN, batchNumber: 1, status: 'PLANNED', tx: null, createdAt: '2026-11-17T12:00:00.000Z' });
  });

  it('batch totals always satisfy the contract price check (pay·den == alloc·num)', () => {
    const t = terms({ priceNumerator: 3n, priceDenominator: 2n, targetFunding: 10_000n, minPledge: 0n, maxPledge: 10_000n, allocation: { ...terms().allocation, maxSupply: 10_000n } });
    const os = [2n, 4n, 6n, 10n].map((u) => offer({ units: u, give: (u * 3n) / 2n }));
    const [b] = plan(os, {}, t).batches;
    expect(b!.totalFunding * 2n).toBe(b!.totalAllocation * 3n);
  });

  it.each([
    ['CONSUMED'],
    ['EXPIRED'],
    ['ROOT_PENDING'],
    ['SETTLED'],
    ['SETTLEMENT_PENDING'],
    ['INVALID'],
    ['REJECTED'],
    ['RECEIVED'],
  ] as const)('skips an offer whose liveness is %s', (status) => {
    const a = offer();
    const b = offer();
    const p = plan([a, b], {}, terms(), req([a, b]), liveMap([a, b], { [a.offerId]: status }));
    expect(reasons(p)).toEqual({ [a.offerId]: 'NOT_LIVE' });
    expect(p.batches[0]!.offerIds).toEqual([b.offerId]);
  });

  it('skips an offer with no liveness record (fail closed)', () => {
    const a = offer();
    const p = plan([a], {}, terms(), req([a]), new Map());
    expect(reasons(p)).toEqual({ [a.offerId]: 'NOT_LIVE' });
    expect(p.batches).toEqual([]);
  });

  it('skips offers not named in the request, and ignores requested ids that were not supplied', () => {
    const a = offer();
    const b = offer();
    const p = plan([a, b], {}, terms(), req([a], { offerIds: [a.offerId, hex(999, '6')] }));
    expect(reasons(p)).toEqual({ [b.offerId]: 'NOT_REQUESTED' });
    expect(p.batches[0]!.offerIds).toEqual([a.offerId]);
  });

  it('follows request order, not array order', () => {
    const a = offer();
    const b = offer();
    const c = offer();
    const p = plan([a, b, c], {}, terms(), req([a], { offerIds: [c.offerId, a.offerId, b.offerId] }));
    expect(p.batches[0]!.offerIds).toEqual([c.offerId, a.offerId, b.offerId]);
  });

  it('wrong network, wrong want colour, wrong give colour, extra legs are rejected', () => {
    const os = [
      offer({ network: 'preprod' }),
      offer({ wantToken: OTHER }),
      offer({ giveToken: OTHER }),
      offer({ extraWant: true }),
      offer({ extraGive: true }),
      offer({ units: 0n, give: 0n }),
    ];
    const r = reasons(plan(os));
    expect(Object.values(r)).toEqual(['WRONG_NETWORK', 'WRONG_WANT', 'WRONG_GIVE', 'WRONG_WANT', 'WRONG_GIVE', 'WRONG_WANT']);
  });

  it('accepts hex in any case / with 0x for ids and colours', () => {
    const a = offer({ wantToken: '0x' + ALLOC.toUpperCase(), giveToken: FUND.toUpperCase() });
    const p = plan([a], {}, terms(), req([a], { offerIds: ['0x' + a.offerId.toUpperCase()] }));
    expect(p.skipped).toEqual([]);
    expect(p.batches[0]!.offerIds).toEqual([a.offerId]);
  });

  it('price must be exact in both directions', () => {
    const over = offer({ units: 5n, give: 10n * U + 1n });
    const under = offer({ units: 5n, give: 10n * U - 1n });
    expect(Object.values(reasons(plan([over, under])))).toEqual(['WRONG_PRICE', 'WRONG_PRICE']);
  });

  it('enforces min and max pledge (inclusive bounds)', () => {
    const lo = offer({ units: 1n, give: 2n * U }); // == min
    const tooLo = offer({ units: 1n, give: 2n * U, id: hex(500, '1') });
    const hi = offer({ units: 25n }); // 50 tUSD == max
    const tooHi = offer({ units: 26n });
    const t = terms({ minPledge: 2n * U });
    const p = plan([lo, hi, tooHi], {}, t);
    expect(reasons(p)).toEqual({ [tooHi.offerId]: 'ABOVE_MAX_PLEDGE' });
    const p2 = plan([tooLo], {}, terms({ minPledge: 3n * U }));
    expect(reasons(p2)).toEqual({ [tooLo.offerId]: 'BELOW_MIN_PLEDGE' });
  });

  it('skips an offer without backing inputs', () => {
    const a = offer({ nullifiers: [] });
    expect(reasons(plan([a]))).toEqual({ [a.offerId]: 'NO_BACKING_INPUT' });
  });

  it('skips oversize offers', () => {
    const a = offer({ size: 200_000 });
    expect(reasons(plan([a]))).toEqual({ [a.offerId]: 'TOO_LARGE' });
  });

  it('throws when request and terms disagree on the campaign, or the cap is invalid', () => {
    const a = offer();
    expect(() => plan([a], {}, terms(), req([a], { campaignId: hex(77, 'c') }))).toThrow('different campaigns');
    expect(() => plan([a], {}, terms(), req([a], { maxOffersPerTx: 0 }))).toThrow('positive integer');
    expect(() => plan([a], {}, terms({ priceDenominator: 0n }))).toThrow('price must be positive');
  });

  it('rejects a LivenessSource passed where the pure Map is expected, with a pointer to the adapter', () => {
    const a = offer();
    expect(() => planBatches(req([a]), [a], {} as never, terms())).toThrow('createSettlementEngine');
  });
});

// ───────────────────────────── caps ─────────────────────────────

describe('planBatches: target and allocation caps', () => {
  it('stops at the funding target, then keeps filling with offers that still fit', () => {
    const os = [offer({ units: 25n }), offer({ units: 25n }), offer({ units: 25n }), offer({ units: 25n }), offer({ units: 1n })];
    const p = plan(os, { settled: { funding: 2n * U, allocation: 1n } });
    // 2 + 50·3 = 152; 4th (50) → 202 > 200 skip; 1 unit (2) → 154 ok.
    expect(reasons(p)).toEqual({ [os[3]!.offerId]: 'EXCEEDS_TARGET' });
    expect(p.batches[0]!.totalFunding).toBe(152n * U);
  });

  it('respects already-settled totals from the chain', () => {
    const a = offer({ units: 5n });
    const p = plan([a], { settled: { funding: 195n * U, allocation: 0n } });
    expect(reasons(p)).toEqual({ [a.offerId]: 'EXCEEDS_TARGET' });
  });

  it('cannot plan beyond maxAllocation even when the target would allow it', () => {
    const t = terms({ allocation: { ...terms().allocation, maxSupply: 10n }, targetFunding: 1_000n * U });
    const a = offer({ units: 8n });
    const b = offer({ units: 3n });
    const c = offer({ units: 2n });
    const p = plan([a, b, c], {}, t);
    expect(reasons(p)).toEqual({ [b.offerId]: 'EXCEEDS_ALLOCATION' });
    expect(p.batches[0]!.totalAllocation).toBe(10n);
  });

  it('exactly reaching the target is allowed', () => {
    const os = Array.from({ length: 4 }, () => offer({ units: 25n }));
    const p = plan(os);
    expect(p.skipped).toEqual([]);
    expect(p.batches.reduce((a, b) => a + b.totalFunding, 0n)).toBe(200n * U);
  });
});

// ───────────────────────────── chunking ─────────────────────────────

describe('planBatches: chunking', () => {
  it('chunks by min(req.maxOffersPerTx, opts.maxOffersPerTx), numbering batches 1..n', () => {
    const os = Array.from({ length: 7 }, () => offer({ units: 1n }));
    expect(plan(os, {}, terms(), req(os, { maxOffersPerTx: 3 })).batches.map((b) => b.offerIds.length)).toEqual([3, 3, 1]);
    const p = plan(os, { maxOffersPerTx: 2 }, terms(), req(os, { maxOffersPerTx: 3 }));
    expect(p.batches.map((b) => b.offerIds.length)).toEqual([2, 2, 2, 1]);
    expect(p.batches.map((b) => b.batchNumber)).toEqual([1, 2, 3, 4]);
    expect(new Set(p.batches.map((b) => b.id)).size).toBe(4);
    expect(p.batches.flatMap((b) => b.offerIds)).toEqual(os.map((o) => o.offerId));
  });

  it('number form of the 5th argument is maxOffersPerTx', () => {
    const os = Array.from({ length: 5 }, () => offer({ units: 1n }));
    expect(planBatches(req(os), os, liveMap(os), terms(), 2).map((b) => b.offerIds.length)).toEqual([2, 2, 1]);
  });

  it('chunks by the byte budget too', () => {
    const os = Array.from({ length: 5 }, () => offer({ units: 1n, size: 40_000 }));
    const p = plan(os, { maxBatchOfferBytes: 100_000 });
    expect(p.batches.map((b) => b.offerIds.length)).toEqual([2, 2, 1]);
  });

  it('every batch total equals the sum of its offers; grand total equals the selection', () => {
    const os = Array.from({ length: 9 }, (_, i) => offer({ units: BigInt(i + 1) }));
    const p = plan(os, {}, terms(), req(os, { maxOffersPerTx: 4 }));
    const sum = p.batches.reduce((a, b) => a + b.totalAllocation, 0n);
    expect(sum).toBe(45n);
    for (const b of p.batches) expect(b.totalFunding).toBe(b.totalAllocation * 2n * U);
  });

  it('no offers ⇒ no batches', () => {
    expect(plan([]).batches).toEqual([]);
  });
});

// ───────────────────────────── attacks ─────────────────────────────

describe('attacks (offer layer)', () => {
  it('settle with a consumed input: an offer whose nullifier is spent never enters a batch', async () => {
    const a = offer();
    const b = offer();
    const src: NullifierLiveness = {
      checkNullifiers: async (ns) => new Map(ns.map((n) => [n, { spent: n === a.inputs[0]!.nullifier, known: true, txHash: 'ab'.repeat(32) }])),
      isRootRecent: async () => true,
    };
    const live = await livenessFromChain([a, b], src);
    expect(live.get(a.offerId)).toMatchObject({ status: 'CONSUMED', spentNullifier: a.inputs[0]!.nullifier, spendingTxHash: 'ab'.repeat(32) });
    const p = plan([a, b], {}, terms(), req([a, b]), live);
    expect(reasons(p)).toEqual({ [a.offerId]: 'NOT_LIVE' });
  });

  it('consumed between planning and execution: executeBatch abandons before proving', async () => {
    const a = offer();
    const [batch] = plan([a]).batches;
    const out = await executeBatch(batch!, {
      ...fakeDeps([a]),
      recheckLive: async () => new Map([[a.offerId, { ...LIVE, status: 'CONSUMED' as const }]]),
    });
    expect(out.status).toBe('FAILED');
    expect(out.tx).toBeNull();
    expect(out.error).toContain('CONSUMED');
  });

  it('same-coin pledge offered twice in one plan: only the first is counted', () => {
    const coin = hex(4242, '9');
    const a = offer({ nullifiers: [coin] });
    const b = offer({ nullifiers: [coin] });
    const c = offer({ nullifiers: [hex(1, '8'), coin] }); // shares one of two inputs
    const p = plan([a, b, c]);
    expect(reasons(p)).toEqual({ [b.offerId]: 'SHARED_NULLIFIER', [c.offerId]: 'SHARED_NULLIFIER' });
    expect(p.batches[0]!.totalFunding).toBe(a.gives[0]!.amount);
  });

  it('same-coin pledge across two batches of one plan is impossible (dedupe is plan-wide, not per batch)', () => {
    const coin = hex(4343, '9');
    const os = [offer(), offer({ nullifiers: [coin] }), offer(), offer({ nullifiers: [coin] })];
    const p = plan(os, {}, terms(), req(os, { maxOffersPerTx: 2 }));
    expect(p.batches.flatMap((b) => b.offerIds)).not.toContain(os[3]!.offerId);
    expect(reasons(p)).toEqual({ [os[3]!.offerId]: 'SHARED_NULLIFIER' });
  });

  it('same-coin pledge across two separate plans: reservedNullifiers from in-flight batches exclude it', () => {
    const coin = hex(4444, '9');
    const first = offer({ nullifiers: [coin] });
    const p1 = plan([first]);
    const reserved = [first.inputs[0]!.nullifier];
    const again = offer({ nullifiers: [coin.toUpperCase()] });
    const p2 = plan([again], { reservedNullifiers: reserved });
    expect(p1.batches).toHaveLength(1);
    expect(reasons(p2)).toEqual({ [again.offerId]: 'SHARED_NULLIFIER' });
  });

  it('replayed offer (same offerId submitted twice) is counted once', () => {
    const a = offer();
    const replay = { ...a, rawBytes: new Uint8Array(a.rawBytes) };
    const p = plan([a, replay], {}, terms(), req([a], { offerIds: [a.offerId, a.offerId] }));
    expect(p.batches[0]!.offerIds).toEqual([a.offerId]);
    expect(p.batches[0]!.totalFunding).toBe(a.gives[0]!.amount);
    expect(reasons(p)).toEqual({ [a.offerId]: 'DUPLICATE_OFFER' });
  });

  it('a batch listing the same offer twice is refused by executeBatch', async () => {
    const a = offer();
    const [b] = plan([a]).batches;
    const bad: SettlementBatch = { ...b!, offerIds: [a.offerId, a.offerId] };
    const out = await executeBatch(bad, fakeDeps([a]));
    expect(out).toMatchObject({ status: 'FAILED', tx: null });
    expect(out.error).toContain('same offer twice');
  });

  it('stale root: an offer citing a root outside the recency window is EXPIRED, never LIVE', async () => {
    const fresh = offer({ roots: ['fresh'] });
    const stale = offer({ roots: ['stale'] });
    const src: NullifierLiveness = {
      checkNullifiers: async (ns) => new Map(ns.map((n) => [n, { spent: false, known: true }])),
      isRootRecent: async (r) => r === 'fresh',
    };
    const live = await livenessFromChain([fresh, stale], src);
    expect(live.get(stale.offerId)).toMatchObject({ status: 'EXPIRED', reason: 'stale root' });
    expect(live.get(fresh.offerId)!.status).toBe('LIVE');
    expect(reasons(plan([fresh, stale], {}, terms(), req([fresh, stale]), live))).toEqual({ [stale.offerId]: 'NOT_LIVE' });
  });

  it('unknown nullifier status (mirror unavailable) fails closed', async () => {
    const a = offer();
    const src: NullifierLiveness = {
      checkNullifiers: async (ns) => new Map(ns.map((n) => [n, { spent: false, known: false }])),
      isRootRecent: async () => true,
    };
    const live = await livenessFromChain([a], src);
    expect(live.get(a.offerId)!.status).toBe('ROOT_PENDING');
    expect(plan([a], {}, terms(), req([a]), live).batches).toEqual([]);
  });

  it('an offer for another campaign (wants another colour) cannot be settled into this one', () => {
    const other = offer({ wantToken: hex(1234, 'd') });
    expect(reasons(plan([other]))).toEqual({ [other.offerId]: 'WRONG_WANT' });
  });

  it('an offer that wants more allocation than it pays for (price cheat) is rejected', () => {
    const cheat = offer({ units: 10n, give: 10n * U });
    expect(reasons(plan([cheat]))).toEqual({ [cheat.offerId]: 'WRONG_PRICE' });
  });
});

// ───────────────────────────── seam adapter ─────────────────────────────

describe('createSettlementEngine (offer-indexer seam shape)', () => {
  it('plans from a LivenessSource and chain-settled totals', async () => {
    const os = [offer({ units: 25n }), offer({ units: 25n })];
    const engine = createSettlementEngine({
      loadCampaign: async () => ({ ok: true, value: { terms: terms(), settled: { funding: 160n * U, allocation: 80n } } }),
      executionDeps: async () => {
        throw new Error('not used');
      },
      plan: fixed,
    });
    const src: NullifierLiveness = {
      checkNullifiers: async (ns) => new Map(ns.map((n) => [n, { spent: false, known: true }])),
      isRootRecent: async () => true,
    };
    const batches = await engine.planBatches(req(os), os, src);
    // 160 + 50 = 210 > 200 for both: nothing fits.
    expect(batches).toEqual([]);
  });

  it('surfaces a registry read failure instead of planning on guesses', async () => {
    const engine = createSettlementEngine({
      loadCampaign: async () => ({ ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'The Midnight indexer is not reachable.' } }),
      executionDeps: async () => {
        throw new Error('not used');
      },
    });
    await expect(engine.planBatches(req([]), [], { checkNullifiers: async () => new Map(), isRootRecent: async () => true })).rejects.toThrow('not reachable');
  });
});

// ───────────────────────────── executeBatch offline guards ─────────────────────────────

function fakeDeps(offers: DecodedOffer[]): ExecuteDeps {
  const boom = () => {
    throw new Error('network must not be touched in this test');
  };
  return {
    network: 'preview',
    registryAddress: terms().registryAddress,
    fundingColor: FUND,
    allocationColor: ALLOC,
    offerBytes: new Map(offers.map((o) => [o.offerId, o.rawBytes])),
    providers: new Proxy({}, { get: boom }) as never,
    wallet: new Proxy({}, { get: boom }) as never,
    compiledContract: null,
    privateStateId: 'test',
  };
}

describe('executeBatch: offline guards (network path NOT RUN)', () => {
  it('refuses a batch that is not PLANNED', async () => {
    const a = offer();
    const [b] = plan([a]).batches;
    const out = await executeBatch({ ...b!, status: 'CONFIRMED' }, fakeDeps([a]));
    expect(out).toMatchObject({ status: 'FAILED', tx: null });
    expect(out.error).toContain('not PLANNED');
  });

  it('refuses when offer bytes are missing', async () => {
    const a = offer();
    const [b] = plan([a]).batches;
    const out = await executeBatch(b!, { ...fakeDeps([]) });
    expect(out.status).toBe('FAILED');
    expect(out.error).toContain('bytes are missing');
  });

  it('preconditions reject empty batches and non-positive totals', () => {
    const base: SettlementBatch = { id: 'x', campaignId: CAMPAIGN, batchNumber: 1, offerIds: [], totalFunding: 1n, totalAllocation: 1n, status: 'PLANNED', tx: null, createdAt: '' };
    expect(() => preconditions(base, { offerBytes: new Map() })).toThrow(SettlementAbort);
    expect(() => preconditions({ ...base, offerIds: ['a'], totalFunding: 0n }, { offerBytes: new Map() })).toThrow('positive');
  });

  it('never reports CONFIRMED without a tx (failure keeps tx null and reports status updates)', async () => {
    const a = offer();
    const [b] = plan([a]).batches;
    const seen: string[] = [];
    const out = await executeBatch(b!, { ...fakeDeps([a]), onStatus: (x) => seen.push(x.status) });
    expect(out.tx).toBeNull();
    expect(out.status).not.toBe('CONFIRMED');
    expect(seen.at(-1)).toBe('FAILED');
  });
});

describe('checkNetZero', () => {
  type TT = { tag: string; raw?: string };
  const S = (raw: string): TT => ({ tag: 'shielded', raw });
  it('accepts exact zero on funding and allocation, and dust deficits', () => {
    expect(() => checkNetZero(new Map<TT, bigint>([[S(FUND), 0n], [S(ALLOC), 0n], [{ tag: 'dust' }, -5n]]), FUND, ALLOC)).not.toThrow();
  });
  it('rejects any negative token (merged tx short of something)', () => {
    expect(() => checkNetZero(new Map([[S(OTHER), -1n]]), FUND, ALLOC)).toThrow('short 1');
  });
  it('rejects a funding or allocation surplus (pay or mint mismatch)', () => {
    expect(() => checkNetZero(new Map([[S(FUND), 3n]]), FUND, ALLOC)).toThrow('Funding does not net to 0');
    expect(() => checkNetZero(new Map([[S(ALLOC.toUpperCase()), 2n]]), FUND, ALLOC)).toThrow('Allocation does not net to 0');
  });
});
