// Routes + seed for the demo / sensitive-beneficiary work:
//   GET /api/campaigns/[id]/terms (public, chain-read, 404 NOT_REGISTERED)
//   PATCH /api/campaigns/[id]/privacy
//   GET /api/evidence/[id]/url denies the organiser on sensitive campaigns
//   campaign JSON carries isDemo / sensitiveBeneficiary / sourceUrls
//   scripts/db/seed-demo.ts: content rules + idempotency
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSupabase } from './fake-supabase';

const state = vi.hoisted(() => ({ user: null as null | { id: string; email: string; email_confirmed_at: string }, db: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', async () => ({
  createSupabaseServerClient: async () => state.db,
  isSupabaseConfigured: (await import('@/lib/supabase/env')).isSupabaseConfigured,
}));
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdminClient: () => state.db }));

class Db extends FakeSupabase {
  authUsers: { id: string; email: string; user_metadata: Record<string, unknown> }[] = [];
  auth = {
    getUser: async () => ({ data: { user: state.user }, error: null }),
    admin: {
      createUser: async (o: { email: string; user_metadata: Record<string, unknown> }) => {
        const id = this.nextId();
        this.authUsers.push({ id, email: o.email, user_metadata: o.user_metadata });
        // mirrors the on_auth_user_created trigger
        this.table('profiles').push({ id, email: o.email, display_name: String(o.user_metadata.display_name ?? ''), role: 'contributor', verification_status: 'unverified', created_at: '' });
        return { data: { user: { id } }, error: null };
      },
    },
  };
  storage = { from: () => ({ createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://s.test/${p}` }, error: null }) }) };
  constructor() {
    super();
    this.uniques.profiles = [['id']];
    this.uniques.milestones = [['campaign_id', 'position']];
    this.noId.add('profiles');
  }
}

const K = (b: string) => b.repeat(32);
const U = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const ADMIN = U(1), ORG = U(2), REV = U(3), CID = U(10), CID2 = U(11), EV = U(30), MS = U(20);
const REGISTRY = K('7a');
let db: Db;
const signIn = (id: string | null) => (state.user = id ? { id, email: `${id}@x.org`, email_confirmed_at: '2026-11-01T00:00:00Z' } : null);
const ctx = (p: Record<string, string>) => ({ params: Promise.resolve(p) as never });
const req = (method = 'GET', body?: unknown) =>
  new Request('http://t', { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' }, ...(body ? { body: JSON.stringify(body) } : {}) });
async function call(r: Promise<Response>) {
  const res = await r;
  return { status: res.status, body: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function campaign(id: string, over: Record<string, unknown> = {}) {
  return {
    id, slug: `s-${id.slice(-2)}`, title: 'T', category: 'community', summary: '', description: '', problem_statement: '', cover_image_url: null,
    organizer_id: ORG, organizer_name: 'O', organizer_bio: '', organizer_verification: 'verified', target_amount: '100000000', token_color: null,
    deadline: '2027-02-28T23:59:59Z', review_deadline: null, chain_campaign_id: K(id.slice(-2) === '10' ? 'a1' : 'a2'), contract_address: null,
    deploy_tx_hash: null, metadata_hash: null, app_status: 'live', network: 'preview', budget: [], faq: [], organizer_key: null, admin_key: null,
    admin_profile_id: null, featured: false, created_at: '', is_demo: true, sensitive_beneficiary: false, source_urls: ['https://www.bbs.bt/?p=244938'],
    funding_color: null, allocation_color: null, allocation_symbol: null, price_num: '1000000', price_den: '1', target_funding: null,
    min_pledge: '1000000', max_pledge: null, self_serve_threshold: '0', registry_address: null, ...over,
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
  vi.stubEnv('ADMIN_EMAILS', '');
  db = new Db();
  state.db = db;
  signIn(null);
  for (const [id, role] of [[ADMIN, 'admin'], [ORG, 'organizer'], [REV, 'reviewer']] as const) {
    db.table('profiles').push({ id, email: `${id}@x.org`, display_name: 'x', role, verification_status: 'verified', created_at: '' });
  }
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/campaigns/[id]/terms', () => {
  it('404 NOT_REGISTERED until the campaign is on chain; 404 NOT_FOUND for non-public campaigns', async () => {
    db.table('campaigns').push(campaign(CID), campaign(CID2, { app_status: 'ready_to_deploy' }));
    const { GET } = await import('@/app/api/campaigns/[id]/terms/route');
    const r = await call(GET(req(), ctx({ id: CID })));
    expect(r).toMatchObject({ status: 404, body: { error: { code: 'NOT_REGISTERED' } } });
    expect((await call(GET(req(), ctx({ id: CID2 })))).body.error.code).toBe('NOT_FOUND');
  });

  it('returns the registry’s terms (bigints as strings), by uuid or chain id, with no auth', async () => {
    db.table('campaigns').push(campaign(CID, { registry_address: REGISTRY }));
    const seams = await import('@/lib/offer-indexer/seams');
    const calls: string[][] = [];
    seams.registerRegistryReader({
      readCampaignTerms: async (a, c) => {
        calls.push([a, c]);
        return {
          ok: true,
          value: {
            campaignId: c, registryAddress: a, network: 'preview', fundingColor: K('fc'),
            allocation: { campaignId: c, color: K('ac'), symbol: 'OP-TRISHULI', decimals: 0, maxSupply: 100n },
            priceNumerator: 1_000_000n, priceDenominator: 1n, targetFunding: 100_000_000n, minPledge: 1_000_000n, maxPledge: 100_000_000n,
            selfServeThreshold: 0n, deadline: 1_803_859_199, metadataCommitment: K('11'),
          },
        };
      },
      readCampaignChainState: async () => ({ ok: false, error: { code: 'UNKNOWN', message: '' } }),
    });
    const { GET } = await import('@/app/api/campaigns/[id]/terms/route');
    const a = await call(GET(req(), ctx({ id: CID })));
    const b = await call(GET(req(), ctx({ id: K('a1') })));
    expect(a.status).toBe(200);
    expect(a.body).toEqual(b.body);
    expect(a.body).toMatchObject({
      campaignId: CID, chainCampaignId: K('a1'), isDemo: true, source: 'registry',
      terms: { priceNumerator: '1000000', targetFunding: '100000000', allocation: { color: K('ac'), maxSupply: '100' } },
    });
    expect(calls[0]).toEqual([REGISTRY, K('a1')]);
  });

  it('a registry that does not hold the campaign → NOT_REGISTERED; an unreachable one → 503', async () => {
    db.table('campaigns').push(campaign(CID, { registry_address: REGISTRY }));
    const seams = await import('@/lib/offer-indexer/seams');
    let code = 'NOT_FOUND';
    seams.registerRegistryReader({
      readCampaignTerms: async () => ({ ok: false, error: { code: code as 'NOT_FOUND', message: 'x' } }),
      readCampaignChainState: async () => ({ ok: false, error: { code: 'UNKNOWN', message: '' } }),
    });
    const { GET } = await import('@/app/api/campaigns/[id]/terms/route');
    expect((await call(GET(req(), ctx({ id: CID })))).body.error.code).toBe('NOT_REGISTERED');
    code = 'INDEXER_UNAVAILABLE';
    expect((await call(GET(req(), ctx({ id: CID })))).status).toBe(503);
  });
});

describe('PATCH /api/campaigns/[id]/privacy', () => {
  it('organiser can protect; cannot lift after submission; admin can', async () => {
    db.table('campaigns').push(campaign(CID, { app_status: 'submitted' }));
    const { PATCH } = await import('@/app/api/campaigns/[id]/privacy/route');
    signIn(ORG);
    const on = await call(PATCH(req('PATCH', { sensitiveBeneficiary: true }), ctx({ id: CID })));
    expect(on.body.campaign).toMatchObject({ sensitiveBeneficiary: true, isDemo: true, sourceUrls: ['https://www.bbs.bt/?p=244938'] });
    expect((await call(PATCH(req('PATCH', { sensitiveBeneficiary: false }), ctx({ id: CID })))).status).toBe(403);
    signIn(REV);
    expect((await call(PATCH(req('PATCH', { sensitiveBeneficiary: false }), ctx({ id: CID })))).status).toBe(404);
    signIn(ADMIN);
    expect((await call(PATCH(req('PATCH', { sensitiveBeneficiary: false }), ctx({ id: CID })))).body.campaign.sensitiveBeneficiary).toBe(false);
    expect(db.table('audit_events').filter((e) => e.event_type === 'campaign.privacy_updated')).toHaveLength(2);
  });
});

describe('GET /api/evidence/[id]/url on a sensitive campaign', () => {
  function seedEvidence(sensitive: boolean) {
    db.table('campaigns').push(campaign(CID, { sensitive_beneficiary: sensitive }));
    db.table('milestones').push({ id: MS, campaign_id: CID, position: 0, beneficiary_profile_id: null });
    db.table('reviewers').push({ id: U(40), campaign_id: CID, slot: 0, reviewer_profile_id: REV, status: 'key_registered' });
    db.table('evidence').push({ id: EV, campaign_id: CID, milestone_id: MS, position: 0, file_name: 'report.pdf', storage_path: `${CID}/${U(50)}`, sha256: K('aa') });
  }

  it('organiser of the campaign, reviewer and admin get a link; anyone else 404 (existence not revealed)', async () => {
    seedEvidence(true);
    db.table('profiles').push({ id: U(5), email: 'o2@x.org', display_name: 'x', role: 'organizer', verification_status: 'verified', created_at: '' });
    const { GET } = await import('@/app/api/evidence/[id]/url/route');
    signIn(U(5)); // another organiser
    expect((await call(GET(req(), ctx({ id: EV })))).status).toBe(404);
    for (const u of [ORG, REV, ADMIN]) {
      signIn(u);
      expect((await call(GET(req(), ctx({ id: EV })))).status).toBe(200);
    }
  });

  it('non-sensitive campaign: organiser keeps access', async () => {
    seedEvidence(false);
    const { GET } = await import('@/app/api/evidence/[id]/url/route');
    signIn(ORG);
    expect((await call(GET(req(), ctx({ id: EV })))).status).toBe(200);
  });
});

describe('scripts/db/seed-demo.ts', () => {
  it('content: demo-labelled, sourced over https, no real names, milestones sum to target, footbridge = 100 tUSD', async () => {
    const { CAMPAIGNS, DEMO_ORGANISER, DEMO_REVIEWERS } = await import('../../scripts/db/seed-demo');
    expect(CAMPAIGNS.map((c) => c.slug)).toEqual(['demo-nepal-trishuli-footbridge', 'demo-bhutan-haa-shelter-water', 'demo-aceh-clean-water']);
    expect(DEMO_ORGANISER.name).toBe('OpenPalm demo organiser');
    expect(DEMO_REVIEWERS.map((r) => r.name)).toEqual(['Demo reviewer 1', 'Demo reviewer 2', 'Demo reviewer 3']);
    for (const e of [DEMO_ORGANISER, ...DEMO_REVIEWERS]) expect(e.email).toMatch(/@demo\.openpalm\.invalid$/);
    for (const c of CAMPAIGNS) {
      expect(c.summary).toMatch(/^Demonstration/);
      expect(c.summary).toMatch(/not a real appeal/);
      expect(c.sources.length).toBeGreaterThan(0);
      for (const s of c.sources) expect(s.url).toMatch(/^https:\/\//);
      expect(c.milestones.length).toBeGreaterThanOrEqual(2);
      expect(c.milestones.length).toBeLessThanOrEqual(3);
      expect(c.milestones.reduce((s, m) => s + m.tusd, 0)).toBe(c.targetTusd);
      for (const m of c.milestones) expect(m.beneficiaryLabel).toMatch(/\(demonstration\)$/);
    }
    expect(CAMPAIGNS[0]!.targetTusd).toBe(100);
    expect(CAMPAIGNS[1]!.targetTusd).toBeGreaterThan(100);
    expect(CAMPAIGNS[2]!.targetTusd).toBeGreaterThan(100);
  });

  it('is idempotent by slug and never writes chain fields', async () => {
    const { seedDemo } = await import('../../scripts/db/seed-demo');
    const first = await seedDemo(db as never, 'preview');
    expect(first.results.map((r) => r.action)).toEqual(['created', 'created', 'created']);
    expect(first.organiser.created).toBe(true);
    const second = await seedDemo(db as never, 'preview');
    expect(second.results.map((r) => r.action)).toEqual(['updated', 'updated', 'updated']);
    expect(second.organiser.created).toBe(false);
    expect(second.results.map((r) => r.id)).toEqual(first.results.map((r) => r.id));
    const cs = db.table('campaigns');
    expect(cs).toHaveLength(3);
    expect(db.authUsers).toHaveLength(4);
    expect(db.table('milestones')).toHaveLength(8);
    expect(db.table('reviewers').filter((r) => r.status !== 'removed')).toHaveLength(9);
    for (const c of cs) {
      expect(c).toMatchObject({ is_demo: true, app_status: 'ready_to_deploy' });
      for (const k of ['registry_address', 'allocation_color', 'funding_color', 'campaign_registered_tx', 'contract_address', 'deploy_tx_hash', 'organizer_key', 'admin_key', 'metadata_hash']) {
        expect(c[k] ?? null).toBeNull();
      }
      expect(c.chain_campaign_id).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(db.table('profiles').find((p) => p.display_name === 'OpenPalm demo organiser')).toMatchObject({ role: 'organizer' });
    expect(db.table('audit_events').filter((e) => e.event_type === 'campaign.demo_seeded')).toHaveLength(3);
  });

  it('leaves a campaign that is already registered on chain untouched', async () => {
    const { seedDemo } = await import('../../scripts/db/seed-demo');
    await seedDemo(db as never, 'preview');
    const c = db.table('campaigns')[0]!;
    c.registry_address = REGISTRY;
    c.title = 'changed on chain era';
    const r = await seedDemo(db as never, 'preview');
    expect(r.results[0]!.action).toBe('skipped (registered on chain)');
    expect(c.title).toBe('changed on chain era');
  });
});
