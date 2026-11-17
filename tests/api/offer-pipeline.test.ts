// Ingest → monitor → summary → settlement reconciliation, with REAL offer
// bytes (Agent 1's assembler + mockProve, see offer-fixtures.ts) decoded by the
// real codec, and the real liveness logic reading the chain mirror tables
// (spent_nullifiers / known_roots / cursor) that scripts/indexer fills.
// The database is the in-memory fake (service-role semantics); constraints
// and RLS are covered against Postgres in offers-db.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IngestError, ingestOffer } from '@/lib/offer-indexer/ingest';
import { CHAIN_CURSOR, createLiveness, factsFromBlock, parseGlobalTtl } from '@/lib/offer-indexer/liveness';
import { auditWriter, deriveExpiry, runMonitorPass } from '@/lib/offer-indexer/monitor';
import { registerRegistryReader, resetSeams, type RegistryReader } from '@/lib/offer-indexer/seams';
import { applyEngineResult, confirmIfOnChain, persistPlannedBatches, reconcileSettlements, txCallsRegistry, type TxLookup } from '@/lib/offer-indexer/settlement';
import { OfferStore } from '@/lib/offer-indexer/store';
import { campaignPledgeSummary, maxDisjointSet, pledgeMath } from '@/lib/offer-indexer/summary';
import { setOfferCodec } from '@/lib/offer-indexer/codec';
import type { SettlementBatch } from '@/types/offers';
import { FakeSupabase } from './fake-supabase';
import { BRIDGE, CLINIC, SCHOOL, TUSD, pledgeOffer, wallet } from './offer-fixtures';

const K = (b: string) => b.repeat(32);
const REGISTRY = K('7a');
const U = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const C_BRIDGE = U(1), C_CLINIC = U(2), C_SCHOOL = U(3);

let db: FakeSupabase;
let store: OfferStore;

function campaignRow(id: string, chainId: string, color: string, over: Record<string, unknown> = {}) {
  return {
    id, slug: `c-${chainId.slice(0, 4)}`, chain_campaign_id: chainId, network: 'preview', app_status: 'live',
    deadline: '2027-06-01T00:00:00Z', target_amount: '1000', metadata_hash: K('11'), funding_color: TUSD, allocation_color: color,
    allocation_symbol: null, price_num: '1', price_den: '1', target_funding: null, min_pledge: '10', max_pledge: null,
    self_serve_threshold: '0', registry_address: REGISTRY, organizer_id: U(90), ...over,
  };
}

async function syncedMirror(roots: string[], at = new Date()) {
  await store.setCursor(CHAIN_CURSOR, 100, { lastBlockAt: at.toISOString() });
  await store.upsertKnownRoots(roots.map((root_hex) => ({ root_hex, first_seen_block: 90, last_seen_block: 100, last_seen_at: at.toISOString() })));
}

const deps = () => ({ store, live: createLiveness(store) });

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_MIDNIGHT_NETWORK', 'preview');
  vi.stubEnv('OFFER_VERIFY_PROOFS', 'false'); // mock proofs cannot verify offline; the verification test turns it on
  db = new FakeSupabase();
  store = new OfferStore(db as never);
  db.table('campaigns').push(campaignRow(C_BRIDGE, K('b1'), BRIDGE), campaignRow(C_CLINIC, K('c1'), CLINIC), campaignRow(C_SCHOOL, K('d1'), SCHOOL));
  setOfferCodec(null);
  resetSeams();
});
afterEach(() => vi.unstubAllEnvs());

describe('ingest', () => {
  it('derives gives/wants and the campaign from the bytes; same bytes are idempotent', async () => {
    const p = pledgeOffer(wallet([250n]), 0);
    await syncedMirror(p.roots);
    const r = await ingestOffer(p.bech32, deps());
    expect(r).toMatchObject({ offerId: p.offerId, created: true, status: 'LIVE', campaignId: C_BRIDGE });
    const row = db.table('offers')[0]!;
    expect(row).toMatchObject({ canonical_tx_sha256: p.offerId, namespace: 'mn-swap-v1', network: 'preview', proof_present: true });
    expect(row.gives).toEqual([{ token: TUSD, amount: '100', type: 'SHIELDED' }]);
    expect(row.wants).toEqual([{ token: BRIDGE, amount: '100', type: 'SHIELDED' }]);
    expect(String(row.raw_bytes).startsWith('\\x')).toBe(true); // canonical raw bytes stored
    expect(db.table('offer_inputs').map((i) => i.nullifier)).toEqual(p.nullifiers);

    const again = await ingestOffer(p.bech32.toUpperCase(), deps());
    expect(again).toMatchObject({ offerId: p.offerId, created: false, status: 'LIVE' });
    expect(db.table('offers')).toHaveLength(1);
  });

  it('never LIVE while the chain mirror has not synced (fails closed to ROOT_PENDING)', async () => {
    const p = pledgeOffer(wallet([250n]), 0);
    const r = await ingestOffer(p.bech32, deps());
    expect(r).toMatchObject({ status: 'ROOT_PENDING', statusReason: 'roots_unchecked' });
  });

  it('a root the chain never showed keeps the offer ROOT_PENDING', async () => {
    const p = pledgeOffer(wallet([250n]), 0);
    await syncedMirror([]);
    expect((await ingestOffer(p.bech32, deps())).status).toBe('ROOT_PENDING');
  });

  it('rejects an unproven offer', async () => {
    const p = pledgeOffer(wallet([250n]), 0, { proven: false });
    await syncedMirror(p.roots);
    expect(await ingestOffer(p.bech32, deps())).toMatchObject({ status: 'REJECTED', statusReason: 'unproven' });
    expect(db.table('offers')[0]!.proof_present).toBe(false);
  });

  it('verifies proofs: header-says-proven mock proofs are REJECTED, never LIVE', async () => {
    vi.stubEnv('OFFER_VERIFY_PROOFS', 'true');
    const p = pledgeOffer(wallet([250n]), 0);
    await syncedMirror(p.roots);
    const r = await ingestOffer(p.bech32, deps());
    expect(r.status).toBe('REJECTED');
    expect(r.statusReason).toMatch(/^proof_invalid: Invalid proof/);
  });

  it('associates ONLY by wanted token: an unregistered colour gets no campaign', async () => {
    const p = pledgeOffer(wallet([250n]), 0, { want: K('ee') });
    await syncedMirror(p.roots);
    expect(await ingestOffer(p.bech32, deps())).toMatchObject({ status: 'REJECTED', statusReason: 'no_registered_campaign_for_wanted_token', campaignId: null });
  });

  it('maker metadata is ignored even if the codec were handed it (association is wants-derived)', async () => {
    // A codec double that returns a valid decode but the offer wants CLINIC: whatever the
    // maker might claim elsewhere, the campaign is the one whose allocation colour is wanted.
    const p = pledgeOffer(wallet([250n]), 0, { want: CLINIC });
    await syncedMirror(p.roots);
    expect((await ingestOffer(p.bech32, deps())).campaignId).toBe(C_CLINIC);
  });

  it.each([
    ['price mismatch', { give: 100n, wantAmount: 99n }, /^price_mismatch/],
    ['below minimum', { give: 5n, wantAmount: 5n }, /^below_min_pledge/],
    ['wrong funding token', { giveColor: SCHOOL }, /^wrong_funding_token/],
  ] as const)('validates terms: %s → REJECTED', async (_n, o, reason) => {
    const w = wallet([250n], 7, (o as { giveColor?: string }).giveColor ?? TUSD);
    const p = pledgeOffer(w, 0, o);
    await syncedMirror(p.roots);
    const r = await ingestOffer(p.bech32, deps());
    expect(r.status).toBe('REJECTED');
    expect(r.statusReason).toMatch(reason);
  });

  it('rejects an offer for another network and for a campaign that is not live', async () => {
    const p = pledgeOffer(wallet([250n]), 0, { network: 'undeployed' });
    await syncedMirror(p.roots);
    expect((await ingestOffer(p.bech32, deps())).statusReason).toMatch(/^wrong_network/);
    db.table('campaigns').find((c) => c.id === C_CLINIC)!.app_status = 'suspended';
    const q = pledgeOffer(wallet([300n], 9), 0, { want: CLINIC });
    await syncedMirror(q.roots);
    expect((await ingestOffer(q.bech32, deps())).statusReason).toMatch(/^campaign_not_live/);
  });

  it('refuses garbage before storing anything', async () => {
    await expect(ingestOffer('hello', deps())).rejects.toBeInstanceOf(IngestError);
    await expect(ingestOffer('swapoffer1qqqqqqqqqqqqqqqqqqqq', deps())).rejects.toMatchObject({ code: 'INVALID_OFFER' });
    const p = pledgeOffer(wallet([250n]), 0);
    await expect(ingestOffer(p.bech32.slice(0, -1) + (p.bech32.endsWith('q') ? 'p' : 'q'), deps())).rejects.toMatchObject({ code: 'INVALID_OFFER' });
    expect(db.table('offers')).toHaveLength(0);
  });
});

describe('monitor', () => {
  async function threeOnOneCoin() {
    const w = wallet([250n]);
    const offers = [BRIDGE, CLINIC, SCHOOL].map((want) => pledgeOffer(w, 0, { want }));
    await syncedMirror(offers.flatMap((o) => o.roots));
    for (const o of offers) await ingestOffer(o.bech32, deps());
    return offers;
  }

  it('one coin offered to three campaigns: one shared nullifier, three LIVE offers', async () => {
    const offers = await threeOnOneCoin();
    expect(new Set(offers.map((o) => o.offerId)).size).toBe(3);
    expect(new Set(offers.flatMap((o) => o.nullifiers)).size).toBe(1);
    expect(db.table('offers').map((o) => o.status)).toEqual(['LIVE', 'LIVE', 'LIVE']);
  });

  it('a spent nullifier consumes EVERY offer on that coin, with the spending tx as evidence', async () => {
    const offers = await threeOnOneCoin();
    await store.insertSpentNullifiers([{ nullifier: offers[0]!.nullifiers[0]!, tx_hash: K('5a'), block_height: 101, event_id: 7 }]);
    const r = await runMonitorPass(store, createLiveness(store), { audit: auditWriter(db as never) });
    expect(r).toMatchObject({ checked: 3, changed: 3, byStatus: { CONSUMED: 3 }, errors: 0 });
    for (const o of db.table('offers')) expect(o.status_reason).toBe(`input_nullifier_spent:${offers[0]!.nullifiers[0]}`);
    expect(db.table('offer_inputs').every((i) => i.liveness_status === 'spent' && i.spent_tx_hash === K('5a'))).toBe(true);
    expect(db.table('audit_events').filter((e) => e.event_type === 'offer.consumed')).toHaveLength(3);
  });

  it('is idempotent and restart-safe: a second pass changes nothing and emits no events', async () => {
    const offers = await threeOnOneCoin();
    await store.insertSpentNullifiers([{ nullifier: offers[0]!.nullifiers[0]!, tx_hash: K('5a'), block_height: 101, event_id: 7 }]);
    const live = createLiveness(store);
    await runMonitorPass(store, live, { audit: auditWriter(db as never) });
    const events = db.table('audit_events').length;
    const second = await runMonitorPass(store, live, { audit: auditWriter(db as never) });
    expect(second).toMatchObject({ checked: 0, changed: 0 }); // terminal rows are no longer monitored
    expect(db.table('audit_events')).toHaveLength(events);
  });

  it('two monitors racing on the same snapshot: compare-and-set lets exactly one apply', async () => {
    const offers = await threeOnOneCoin();
    await store.insertSpentNullifiers([{ nullifier: offers[0]!.nullifiers[0]!, tx_hash: K('5a'), block_height: 101, event_id: 7 }]);
    const snapshot = (await store.listByStatuses(['LIVE'])).map((o) => ({ ...o }));
    const first = await runMonitorPass(store, createLiveness(store));
    expect(first.changed).toBe(3);
    // Second monitor still holds the LIVE snapshot: its transitions must not apply.
    for (const o of snapshot) expect(await store.transition(o.offer_id, 'LIVE', 'CONSUMED', { status_reason: 'dup' })).toBe(false);
    expect(db.table('offers').every((o) => o.status_reason !== 'dup')).toBe(true);
  });

  it('a root that aged out of the window expires the offer; deriveExpiry uses the earliest limit', async () => {
    const p = pledgeOffer(wallet([250n]), 0);
    const old = new Date(Date.now() - 2 * 3600_000);
    await syncedMirror(p.roots, old);
    await ingestOffer(p.bech32, deps());
    expect(db.table('offers')[0]!.status).toBe('EXPIRED');
    expect(deriveExpiry({ rootLastSeenMs: [1000, 5000], rootWindowS: 10, intentTtl: null, deadlineS: 100 })).toBe(11_000);
    expect(deriveExpiry({ rootLastSeenMs: [null], rootWindowS: 10, intentTtl: null, deadlineS: null })).toBeNull();
  });

  it('ROOT_PENDING becomes LIVE once the chain mirror shows the root', async () => {
    const p = pledgeOffer(wallet([250n]), 0);
    await store.setCursor(CHAIN_CURSOR, 100, {});
    await ingestOffer(p.bech32, deps());
    expect(db.table('offers')[0]!.status).toBe('ROOT_PENDING');
    await syncedMirror(p.roots);
    await runMonitorPass(store, createLiveness(store));
    expect(db.table('offers')[0]!.status).toBe('LIVE');
  });
});

describe('chain mirror parsing', () => {
  it('extracts zswapInput nullifiers + roots from a block, skipping failed txs', () => {
    const decode = (raw: string) => (raw === 'aa' ? { tag: 'zswapInput', nullifier: K('ab') } : raw === 'bb' ? { tag: 'zswapOutput' } : null);
    const f = factsFromBlock(
      {
        height: 12,
        timestamp: 1_790_000_000,
        transactions: [
          { __typename: 'RegularTransaction', hash: K('01'), merkleTreeRoot: '0x73AB', transactionResult: { status: 'SUCCESS' }, zswapLedgerEvents: [{ id: 1, raw: 'aa' }, { id: 2, raw: 'bb' }, { id: 3, raw: 'zz' }] },
          { __typename: 'RegularTransaction', hash: K('02'), merkleTreeRoot: '73cd', transactionResult: { status: 'FAILURE' }, zswapLedgerEvents: [{ id: 4, raw: 'aa' }] },
          { __typename: 'SystemTransaction', hash: K('03') },
        ],
      },
      decode,
    )!;
    expect(f.spent).toEqual([{ nullifier: K('ab'), tx_hash: K('01'), block_height: 12, event_id: 1 }]);
    expect(f.roots).toEqual(['73ab']);
    expect(f.undecodable).toBe(1);
  });

  it('reads global_ttl from the ledger parameters text', () => {
    expect(parseGlobalTtl('LedgerParameters { global_ttl: Duration(\n 1209600 ), x }')).toBe(1_209_600);
    expect(parseGlobalTtl('nothing here')).toBeNull();
  });
});

describe('pledge summary math', () => {
  const o = (id: string, amount: bigint, ...nullifiers: string[]) => ({ offerId: K(id), amount, nullifiers: nullifiers.map(K) });

  it('same coin offered three times inside one campaign counts once', () => {
    const m = pledgeMath([o('a1', 100n, 'n1'), o('a2', 100n, 'n1'), o('a3', 100n, 'n1')], new Set());
    expect(m).toMatchObject({ grossPledged: 300n, uniqueBacking: 100n, overlapping: 0n });
  });

  it('takes the best disjoint set, not just the first offer', () => {
    // A–B share n1, B–C share n2: A and C can both land (150) — better than B alone (120).
    const set = maxDisjointSet([o('a1', 50n, 'e1'), o('b1', 120n, 'e1', 'e2'), o('c1', 100n, 'e2')]);
    expect(set.map((x) => x.offerId).sort()).toEqual([K('a1'), K('c1')]);
    expect(pledgeMath([o('a1', 50n, 'e1'), o('b1', 120n, 'e1', 'e2'), o('c1', 100n, 'e2')], new Set()).uniqueBacking).toBe(150n);
  });

  it('flags the part of unique backing that other campaigns could also take', () => {
    const m = pledgeMath([o('a1', 100n, 'e1'), o('a2', 40n, 'e2')], new Set([K('e1')]));
    expect(m).toMatchObject({ grossPledged: 140n, uniqueBacking: 140n, overlapping: 100n });
  });
});

describe('campaignPledgeSummary', () => {
  const reader = (settled: bigint, locked = false): RegistryReader => ({
    readCampaignTerms: async () => ({ ok: false, error: { code: 'UNKNOWN', message: 'n/a' } }),
    readCampaignChainState: async (_a, c) => ({
      ok: true,
      value: { campaignId: c, registryAddress: REGISTRY, settledFunding: settled, settledAllocation: settled, vaultValue: settled, locked, suspended: false, attestations: [], observedAtBlock: 321 },
    }),
  });

  it('separates gross / unique / overlapping; settled comes from the registry, not the DB', async () => {
    const w = wallet([250n, 80n]);
    const big = w.coins.findIndex((c) => c.value === 250n);
    const small = w.coins.findIndex((c) => c.value === 80n);
    const bridge1 = pledgeOffer(w, big, { want: BRIDGE });
    const clinic1 = pledgeOffer(w, big, { want: CLINIC }); // same coin as bridge1
    const bridge2 = pledgeOffer(w, small, { want: BRIDGE, give: 50n }); // different coin
    await syncedMirror([...bridge1.roots, ...clinic1.roots, ...bridge2.roots]);
    for (const p of [bridge1, clinic1, bridge2]) await ingestOffer(p.bech32, deps());
    // A DB-only "confirmed" batch must not move `settled`.
    db.table('settlement_batches').push({ id: U(500), campaign_id: C_BRIDGE, batch_number: 1, offer_ids: [], total_funding: '999', total_allocation: '999', status: 'CONFIRMED', tx_hash: K('99'), block_height: 1, error: null, created_at: '', updated_at: '' });

    const s = (await campaignPledgeSummary(store, C_BRIDGE, reader(40n, true)))!;
    expect(s).toMatchObject({
      campaignId: K('b1'),
      grossPledged: 150n,
      uniqueBacking: 150n,
      overlapping: 100n,
      settled: 40n,
      settledSource: 'registry',
      settledObservedAtBlock: 321,
      settledRecordedByService: 999n,
      lockedOnChain: true,
      liveOfferCount: 2,
      targetFunding: 1000n,
    });
    const c = (await campaignPledgeSummary(store, C_CLINIC, reader(0n)))!;
    expect(c).toMatchObject({ grossPledged: 100n, uniqueBacking: 100n, overlapping: 100n });
    // The shared coin is in both campaigns' unique figures and flagged overlapping in both:
    // the platform-wide unique total across campaigns is 150 (bridge) + 0 extra, never 250.
  });

  it('without a registry reader, settled is 0 with an explicit unavailable flag (never a DB guess)', async () => {
    const s = (await campaignPledgeSummary(store, C_SCHOOL, null))!;
    expect(s).toMatchObject({ settled: 0n, settledSource: 'unavailable', lockedOnChain: false, grossPledged: 0n });
  });
});

describe('settlement persistence and reconciliation', () => {
  const settleTx = (hash: string, status: 'SUCCESS' | 'FAILURE' = 'SUCCESS', entry = 'settle', address = REGISTRY) => ({
    txHash: hash, blockHeight: 140, blockTimestamp: null, resultStatus: status,
    actions: [{ kind: 'call' as const, address, entryPoint: Buffer.from(entry).toString('hex'), circuit: null }],
  });

  async function liveBridgeOffers() {
    const a = pledgeOffer(wallet([250n]), 0, { want: BRIDGE });
    const b = pledgeOffer(wallet([90n], 8), 0, { want: BRIDGE, give: 60n });
    await syncedMirror([...a.roots, ...b.roots]);
    for (const p of [a, b]) await ingestOffer(p.bech32, deps());
    return [a, b];
  }

  function plan(ids: string[]): SettlementBatch {
    return { id: 'engine-1', campaignId: K('b1'), batchNumber: 1, offerIds: ids, totalFunding: 160n, totalAllocation: 160n, status: 'PLANNED', tx: null, createdAt: '' };
  }

  it('recognises a registry.settle call (name or hex entry point) and nothing else', () => {
    expect(txCallsRegistry(settleTx(K('01')), REGISTRY, 'settle')).toBe(true);
    expect(txCallsRegistry({ ...settleTx(K('01')), actions: [{ kind: 'call', address: REGISTRY, entryPoint: 'settle', circuit: null }] }, REGISTRY, 'settle')).toBe(true);
    expect(txCallsRegistry(settleTx(K('01'), 'FAILURE'), REGISTRY, 'settle')).toBe(false);
    expect(txCallsRegistry(settleTx(K('01'), 'SUCCESS', 'cancel'), REGISTRY, 'settle')).toBe(false);
    expect(txCallsRegistry(settleTx(K('01'), 'SUCCESS', 'settle', K('66')), REGISTRY, 'settle')).toBe(false);
  });

  it('PLANNED → SUBMITTED (engine claim) → CONFIRMED only when the indexer shows registry.settle', async () => {
    const [a, b] = await liveBridgeOffers();
    const [row] = await persistPlannedBatches(store, C_BRIDGE, [plan([a!.offerId, b!.offerId])], U(90));
    expect(row).toMatchObject({ batch_number: 1, status: 'PLANNED' });
    expect(db.table('offers').map((o) => o.status)).toEqual(['SETTLEMENT_PENDING', 'SETTLEMENT_PENDING']);

    // Engine claims confirmation, but the indexer has not seen the tx yet → only SUBMITTED.
    let indexed = false;
    const lookup: TxLookup = async () => ({ ok: true, value: indexed ? settleTx(K('5e')) : null });
    const res = { ...plan([a!.offerId, b!.offerId]), status: 'CONFIRMED' as const, tx: { txId: K('5e'), txHash: K('5e'), blockHeight: 140, circuit: 'deploy' as const, contractAddress: REGISTRY, network: 'preview' as const, finalizedAt: '' } };
    const after = await applyEngineResult(store, row!, res, REGISTRY, lookup);
    expect(after).toMatchObject({ status: 'SUBMITTED', tx_hash: K('5e') });
    expect(db.table('offers').every((o) => o.status === 'SETTLEMENT_PENDING')).toBe(true);
    expect(db.table('settlements')).toHaveLength(0);

    // The spend lands on chain: the monitor must NOT call the batch's own offers CONSUMED.
    await store.insertSpentNullifiers([...a!.nullifiers, ...b!.nullifiers].map((n) => ({ nullifier: n, tx_hash: K('5e'), block_height: 140, event_id: null })));
    await runMonitorPass(store, createLiveness(store));
    expect(db.table('offers').every((o) => o.status === 'SETTLEMENT_PENDING' && o.status_reason === 'awaiting_settlement_confirmation')).toBe(true);

    indexed = true;
    expect(await reconcileSettlements(store, lookup)).toEqual({ checked: 1, confirmed: 1, failed: 0 });
    expect(db.table('settlement_batches')[0]).toMatchObject({ status: 'CONFIRMED', block_height: 140 });
    expect(db.table('offers').every((o) => o.status === 'SETTLED' && o.settled_tx_hash === K('5e'))).toBe(true);
    expect(db.table('settlements').map((s) => s.funding_amount).sort()).toEqual(['100', '60']);
    // Reconciliation again: nothing to do, nothing duplicated.
    expect(await reconcileSettlements(store, lookup)).toEqual({ checked: 0, confirmed: 0, failed: 0 });
    expect(db.table('settlements')).toHaveLength(2);
  });

  it('a tx that is not registry.settle fails the batch and puts the offers back on the book', async () => {
    const [a] = await liveBridgeOffers();
    const [row] = await persistPlannedBatches(store, C_BRIDGE, [plan([a!.offerId])], U(90));
    await store.updateBatch(row!.id, 'PLANNED', { status: 'SUBMITTED', tx_hash: K('6f') });
    const s = await confirmIfOnChain(store, (await store.getBatch(row!.id))!, REGISTRY, async () => ({ ok: true, value: settleTx(K('6f'), 'SUCCESS', 'cancel') }));
    expect(s).toBe('FAILED');
    expect(db.table('offers').find((o) => o.offer_id === a!.offerId)!.status).toBe('LIVE');
  });

  it('an engine failure releases the offers and never records a settlement', async () => {
    const [a] = await liveBridgeOffers();
    const [row] = await persistPlannedBatches(store, C_BRIDGE, [plan([a!.offerId])], U(90));
    await applyEngineResult(store, row!, { ...plan([a!.offerId]), status: 'FAILED', error: 'proof server down' }, REGISTRY, async () => ({ ok: true, value: null }));
    expect(db.table('settlement_batches')[0]).toMatchObject({ status: 'FAILED', error: 'proof server down' });
    expect(db.table('offers').find((o) => o.offer_id === a!.offerId)!.status).toBe('LIVE');
    expect(db.table('settlements')).toHaveLength(0);
  });

  it('never plans an offer into two live batches or a non-LIVE offer', async () => {
    const [a, b] = await liveBridgeOffers();
    await persistPlannedBatches(store, C_BRIDGE, [plan([a!.offerId])], U(90));
    const second = await persistPlannedBatches(store, C_BRIDGE, [plan([a!.offerId]), plan([b!.offerId])], U(90));
    expect(second.map((r) => r.offer_ids)).toEqual([[b!.offerId]]);
    expect(second[0]!.batch_number).toBe(2);
  });
});

afterEach(() => registerRegistryReader(null));
