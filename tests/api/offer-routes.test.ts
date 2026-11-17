// HTTP contract of the offer service: public /v1/* + pledge-summary
// (unauthenticated, rate-limited, CORS), and the organizer/admin settle route
// (idempotent per batch, never SETTLED without an indexer-confirmed tx).
// Real route handlers + real offer bytes; Supabase is the in-memory fake.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SettlementBatch } from '@/types/offers';
import { FakeSupabase } from './fake-supabase';
import { BRIDGE, CLINIC, TUSD, pledgeOffer, wallet } from './offer-fixtures';

const state = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; email_confirmed_at: string | null },
  db: null as unknown,
  lookup: null as null | ((hash: string) => Promise<unknown>),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', async () => ({
  createSupabaseServerClient: async () => state.db,
  isSupabaseConfigured: (await import('@/lib/supabase/env')).isSupabaseConfigured,
}));
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdminClient: () => state.db }));
vi.mock('@/server/indexer/client', async (orig) => ({
  ...(await orig<typeof import('@/server/indexer/client')>()),
  lookupTransaction: (h: string) => (state.lookup ? state.lookup(h) : Promise.resolve({ ok: true, value: null })),
}));

class Db extends FakeSupabase {
  auth = { getUser: async () => ({ data: { user: state.user }, error: null }) };
}

const K = (b: string) => b.repeat(32);
const U = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const ADMIN = U(1), ORG = U(2), OTHER = U(3);
const C_BRIDGE = U(10), C_CLINIC = U(11), C_DRAFT = U(12);
const REGISTRY = K('7a');
let db: Db;

const profile = (id: string, role: string) => ({ id, email: `${id}@x.org`, display_name: 'x', role, verification_status: 'verified', created_at: '2026-11-01T00:00:00Z' });
const campaign = (id: string, chainId: string, color: string, over: Record<string, unknown> = {}) => ({
  id, slug: `c-${chainId.slice(0, 4)}`, title: 'T', category: 'community', summary: '', description: '', problem_statement: '', cover_image_url: null,
  organizer_id: ORG, organizer_name: 'O', organizer_bio: '', organizer_verification: 'verified', target_amount: '1000', token_color: null,
  deadline: '2027-06-01T00:00:00Z', review_deadline: null, chain_campaign_id: chainId, contract_address: null, deploy_tx_hash: null,
  metadata_hash: K('11'), app_status: 'live', network: 'preview', budget: [], faq: [], organizer_key: K('01'), admin_key: K('02'),
  admin_profile_id: ADMIN, featured: false, created_at: '2026-11-01T00:00:00Z', funding_color: TUSD, allocation_color: color,
  allocation_symbol: null, price_num: '1', price_den: '1', target_funding: null, min_pledge: '10', max_pledge: null, self_serve_threshold: '0',
  registry_address: REGISTRY, ...over,
});

const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) as never });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  ({ method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }) as RequestInit;
const get = (ip = '203.0.113.9') => ({ headers: { 'x-forwarded-for': ip } }) as RequestInit;
async function call(res: Promise<Response> | Response) {
  const r = await res;
  return { status: r.status, body: (await r.json()) as Record<string, any>, headers: r.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const signIn = (id: string | null) => (state.user = id ? { id, email: `${id}@x.org`, email_confirmed_at: '2026-11-01T00:00:00Z' } : null);

async function syncMirror(roots: string[]) {
  db.table('offer_indexer_cursors').push({ name: 'chain_blocks', position: 100, detail: { lastBlockAt: new Date().toISOString() }, updated_at: '' });
  for (const r of roots) db.table('known_roots').push({ root_hex: r, first_seen_block: 99, last_seen_block: 100, last_seen_at: new Date().toISOString() });
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
  vi.stubEnv('NEXT_PUBLIC_MIDNIGHT_NETWORK', 'preview');
  vi.stubEnv('OFFER_VERIFY_PROOFS', 'false');
  vi.stubEnv('ADMIN_EMAILS', '');
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network disabled in tests'); }));
  db = new Db();
  state.db = db;
  state.lookup = null;
  signIn(null);
  db.table('profiles').push(profile(ADMIN, 'admin'), profile(ORG, 'organizer'), profile(OTHER, 'contributor'));
  db.table('campaigns').push(campaign(C_BRIDGE, K('b1'), BRIDGE), campaign(C_CLINIC, K('c1'), CLINIC), campaign(C_DRAFT, K('d1'), K('dd'), { app_status: 'draft' }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('POST /v1/offers', () => {
  it('is public: 201 on first sight, 200 on replay of the same bytes, CORS open', async () => {
    const p = pledgeOffer(wallet([250n]), 0);
    await syncMirror(p.roots);
    const { POST } = await import('@/app/api/v1/offers/route');
    const r1 = await call(POST(new Request('http://t/v1/offers', post({ offer: p.bech32 }))));
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ offerId: p.offerId, status: 'LIVE', campaignId: C_BRIDGE, created: true });
    expect(r1.headers.get('access-control-allow-origin')).toBe('*');
    const r2 = await call(POST(new Request('http://t/v1/offers', post({ offer: p.bech32 }))));
    expect(r2).toMatchObject({ status: 200, body: { offerId: p.offerId, created: false } });
    expect(db.table('offers')).toHaveLength(1);
  });

  it('accepts only { offer }: maker metadata (campaignId, amounts…) is refused', async () => {
    const p = pledgeOffer(wallet([250n]), 0);
    const { POST } = await import('@/app/api/v1/offers/route');
    const r = await call(POST(new Request('http://t/v1/offers', post({ offer: p.bech32, campaignId: C_CLINIC }))));
    expect(r.status).toBe(400);
    expect(db.table('offers')).toHaveLength(0);
  });

  it('422 for an invalid offer, 413 above 64 KB, 400 for bad JSON', async () => {
    const { POST } = await import('@/app/api/v1/offers/route');
    expect((await call(POST(new Request('http://t', post({ offer: 'swapoffer1qqqqqqqqqqqqqqqqqqqqqqqq' }))))).body.error.code).toBe('INVALID_OFFER');
    expect((await call(POST(new Request('http://t', post({ offer: 'swapoffer1' + 'q'.repeat(70_000) }))))).status).toBe(413);
    expect((await call(POST(new Request('http://t', post('{nope'))))).status).toBe(400);
  });

  it('rate-limits per IP (30/min)', async () => {
    const { POST } = await import('@/app/api/v1/offers/route');
    for (let i = 0; i < 30; i++) await POST(new Request('http://t', post({ offer: 'x' }, { 'x-forwarded-for': '198.51.100.1' })));
    const r = await call(POST(new Request('http://t', post({ offer: 'x' }, { 'x-forwarded-for': '198.51.100.1' }))));
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBeTruthy();
    expect((await call(POST(new Request('http://t', post({ offer: 'x' }, { 'x-forwarded-for': '198.51.100.2' }))))).status).not.toBe(429);
  });
});

describe('GET /v1/offers and /v1/offers/[offerId]', () => {
  async function seedThree() {
    const w = wallet([250n]);
    const offers = [BRIDGE, CLINIC].map((want) => pledgeOffer(w, 0, { want }));
    const other = pledgeOffer(wallet([90n], 9), 0, { want: BRIDGE, give: 50n });
    await syncMirror([...offers, other].flatMap((o) => o.roots));
    const { POST } = await import('@/app/api/v1/offers/route');
    for (const p of [...offers, other]) await POST(new Request('http://t', post({ offer: p.bech32 })));
    return { offers, other };
  }

  it('lists MIP-0006 payloads without bech32, filters by campaign and status, paginates by cursor', async () => {
    const { offers, other } = await seedThree();
    const { GET } = await import('@/app/api/v1/offers/route');
    const all = await call(GET(new Request('http://t/v1/offers?limit=2', get())));
    expect(all.body.items).toHaveLength(2);
    expect(all.body.items[0]).toMatchObject({ version: 1, namespace: 'mn-swap-v1' });
    expect(all.body.items[0].offerBech32).toBeUndefined();
    expect(all.body.nextCursor).toBeTruthy();
    const next = await call(GET(new Request(`http://t/v1/offers?limit=2&cursor=${all.body.nextCursor}`, get())));
    expect(next.body.items).toHaveLength(1);
    expect(next.body.nextCursor).toBeNull();
    const seen = [...all.body.items, ...next.body.items].map((x: { offerId: string }) => x.offerId).sort();
    expect(seen).toEqual([...offers.map((o) => o.offerId), other.offerId].sort());

    const bridge = await call(GET(new Request(`http://t/v1/offers?campaignId=${C_BRIDGE}`, get())));
    expect(bridge.body.items).toHaveLength(2);
    expect((await call(GET(new Request('http://t/v1/offers?status=CONSUMED', get())))).body.items).toHaveLength(0);
    expect((await call(GET(new Request('http://t/v1/offers?status=bogus', get())))).status).toBe(400);
  });

  it('single offer includes bech32, input nullifiers and the other open offers on the same coin', async () => {
    const { offers } = await seedThree();
    const { GET } = await import('@/app/api/v1/offers/[offerId]/route');
    const r = await call(GET(new Request('http://t', get()), ctx({ offerId: offers[0]!.offerId })));
    expect(r.body).toMatchObject({ offerId: offers[0]!.offerId, offerBech32: offers[0]!.bech32, status: 'LIVE', overlappingOfferIds: [offers[1]!.offerId] });
    expect(r.body.computed.inputNullifiers).toEqual(offers[0]!.nullifiers);
    expect(r.body.computed.status).toBe('live');
    expect((await call(GET(new Request('http://t', get()), ctx({ offerId: K('00') })))).status).toBe(404);
    expect((await call(GET(new Request('http://t', get()), ctx({ offerId: 'zz' })))).status).toBe(404);
  });
});

describe('GET /v1/health', () => {
  it('reports degraded, an unmeasured TTL and the mirror height when the indexer is unreachable', async () => {
    await syncMirror([]);
    const { GET } = await import('@/app/api/v1/health/route');
    const r = await call(GET(new Request('http://t', get())));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      status: 'degraded',
      network: 'preview',
      namespace: 'mn-swap-v1',
      database: 'ok',
      chain: { headHeight: null, mirrorHeight: 100 },
      globalTtl: { measured: false },
      rootWindow: { seconds: 3600, measured: false },
      da: { provider: 'none', configured: true },
    });
    expect(r.body.globalTtl.note).toMatch(/^unmeasured/);
  });
});

describe('GET /api/campaigns/[id]/pledge-summary', () => {
  it('is public, accepts uuid or chain id, and hides non-public campaigns', async () => {
    const { registerRegistryReader } = await import('@/lib/offer-indexer/seams');
    registerRegistryReader({
      readCampaignTerms: async () => ({ ok: false, error: { code: 'UNKNOWN', message: '' } }),
      readCampaignChainState: async (a, c) => ({ ok: true, value: { campaignId: c, registryAddress: a, settledFunding: 25n, settledAllocation: 25n, vaultValue: 25n, locked: false, suspended: false, attestations: [], observedAtBlock: 7 } }),
    });
    const { GET } = await import('@/app/api/campaigns/[id]/pledge-summary/route');
    const a = await call(GET(new Request('http://t', get()), ctx({ id: C_BRIDGE })));
    const b = await call(GET(new Request('http://t', get()), ctx({ id: K('b1') })));
    expect(a.status).toBe(200);
    expect(a.body).toEqual(b.body.computedAt ? { ...b.body, computedAt: a.body.computedAt } : b.body);
    expect(a.body).toMatchObject({ settled: '25', settledSource: 'registry', grossPledged: '0', uniqueBacking: '0', overlapping: '0' });
    expect((await call(GET(new Request('http://t', get()), ctx({ id: C_DRAFT })))).status).toBe(404);
  });
});

describe('POST /api/campaigns/[id]/settle', () => {
  async function liveOffers() {
    const a = pledgeOffer(wallet([250n]), 0, { want: BRIDGE });
    const b = pledgeOffer(wallet([90n], 8), 0, { want: BRIDGE, give: 60n });
    await syncMirror([...a.roots, ...b.roots]);
    const { POST } = await import('@/app/api/v1/offers/route');
    for (const p of [a, b]) await POST(new Request('http://t', post({ offer: p.bech32 })));
    return [a, b];
  }

  function fakeEngine(opts: { confirmTx?: string | null; canExecute?: boolean } = {}) {
    const calls = { plan: 0, exec: 0 };
    const engine = {
      canExecute: opts.canExecute ?? true,
      async planBatches(req: { campaignId: string; offerIds: string[] }, offers: { offerId: string; gives: { amount: bigint }[] }[]): Promise<SettlementBatch[]> {
        calls.plan++;
        const total = offers.reduce((s, o) => s + o.gives[0]!.amount, 0n);
        return [{ id: 'p1', campaignId: req.campaignId, batchNumber: 1, offerIds: offers.map((o) => o.offerId), totalFunding: total, totalAllocation: total, status: 'PLANNED', tx: null, createdAt: '' }];
      },
      async executeBatch(b: SettlementBatch): Promise<SettlementBatch> {
        calls.exec++;
        const tx = opts.confirmTx;
        return tx
          ? { ...b, status: 'CONFIRMED', tx: { txId: tx, txHash: tx, blockHeight: 150, circuit: 'settle', contractAddress: REGISTRY, network: 'preview', finalizedAt: '' } }
          : { ...b, status: 'FAILED', tx: null, error: 'balance failed' };
      },
    };
    return { engine, calls };
  }

  it('requires the organizer or an admin', async () => {
    const { POST } = await import('@/app/api/campaigns/[id]/settle/route');
    expect((await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })))).status).toBe(401);
    signIn(OTHER);
    expect((await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })))).status).toBe(403);
  });

  it('settles once: plan → execute → SETTLED only after the indexer confirms; a replay is idempotent', async () => {
    const [a, b] = await liveOffers();
    const seams = await import('@/lib/offer-indexer/seams');
    const { engine, calls } = fakeEngine({ confirmTx: K('5e') });
    seams.registerSettlementEngine(engine as never);
    state.lookup = async () => ({ ok: true, value: { txHash: K('5e'), blockHeight: 150, blockTimestamp: null, resultStatus: 'SUCCESS', actions: [{ kind: 'call', address: REGISTRY, entryPoint: 'settle', circuit: null }] } });
    signIn(ORG);
    const { POST } = await import('@/app/api/campaigns/[id]/settle/route');
    const r1 = await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })));
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ planned: 1, executed: 1, idempotent: false, execution: 'ran' });
    expect(r1.body.batches[0]).toMatchObject({ batchNumber: 1, status: 'CONFIRMED', totalFunding: '160', blockHeight: 150 });
    expect(db.table('offers').every((o) => o.status === 'SETTLED' && o.settled_tx_hash === K('5e'))).toBe(true);
    expect(db.table('settlements').map((s) => s.offer_id).sort()).toEqual([a!.offerId, b!.offerId].sort());

    const r2 = await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })));
    expect(r2.status).toBe(409); // nothing left to settle — and nothing re-executed
    expect(calls).toEqual({ plan: 1, exec: 1 });
    expect(db.table('settlement_batches')).toHaveLength(1);
    expect(db.table('settlements')).toHaveLength(2);
  });

  it('an engine "confirmed" the indexer has not seen stays SUBMITTED; a concurrent replay does not re-plan or re-execute', async () => {
    await liveOffers();
    const seams = await import('@/lib/offer-indexer/seams');
    const { engine, calls } = fakeEngine({ confirmTx: K('6e') });
    seams.registerSettlementEngine(engine as never);
    signIn(ADMIN);
    const { POST } = await import('@/app/api/campaigns/[id]/settle/route');
    const r1 = await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })));
    expect(r1.body.batches[0]).toMatchObject({ status: 'SUBMITTED', tx: null });
    expect(db.table('offers').every((o) => o.status === 'SETTLEMENT_PENDING')).toBe(true);
    const r2 = await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })));
    expect(r2).toMatchObject({ status: 200, body: { idempotent: true, planned: 0, executed: 0 } });
    expect(r2.body.batches[0].id).toBe(r1.body.batches[0].id);
    expect(calls).toEqual({ plan: 1, exec: 1 });
  });

  it('without a wired settler wallet, batches stay PLANNED (never FAILED, never SETTLED)', async () => {
    await liveOffers();
    const seams = await import('@/lib/offer-indexer/seams');
    const { engine, calls } = fakeEngine({ canExecute: false });
    seams.registerSettlementEngine(engine as never);
    signIn(ORG);
    const { POST } = await import('@/app/api/campaigns/[id]/settle/route');
    const r = await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })));
    expect(r.body).toMatchObject({ planned: 1, executed: 0, execution: 'unavailable' });
    expect(r.body.batches[0].status).toBe('PLANNED');
    expect(calls.exec).toBe(0);
    expect(db.table('offers').some((o) => o.status === 'SETTLED')).toBe(false);
  });

  it('a failed execution releases the offers back to LIVE', async () => {
    await liveOffers();
    const seams = await import('@/lib/offer-indexer/seams');
    seams.registerSettlementEngine(fakeEngine({ confirmTx: null }).engine as never);
    signIn(ORG);
    const { POST } = await import('@/app/api/campaigns/[id]/settle/route');
    const r = await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })));
    expect(r.body.batches[0]).toMatchObject({ status: 'FAILED', error: 'balance failed' });
    expect(db.table('offers').every((o) => o.status === 'LIVE')).toBe(true);
  });

  it('503 when no engine is available, 409 for a campaign that is not live', async () => {
    await liveOffers();
    const seams = await import('@/lib/offer-indexer/seams');
    seams.registerSettlementEngine(null);
    signIn(ORG);
    const { POST } = await import('@/app/api/campaigns/[id]/settle/route');
    expect((await call(POST(new Request('http://t', post({})), ctx({ id: C_BRIDGE })))).body.error.code).toBe('SEAM_UNAVAILABLE');
    signIn(ADMIN);
    expect((await call(POST(new Request('http://t', post({})), ctx({ id: C_DRAFT })))).status).toBe(409);
  });
});
