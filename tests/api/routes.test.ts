// Route-handler tests: real handlers + real src/server/auth.ts, with the Supabase
// clients, the chain reader and the indexer lookup mocked. DB semantics (RLS,
// constraints) are covered against real Postgres in rls.test.ts.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignOnChainState, Result } from '@/lib/chain/types';
import { FakeSupabase } from './fake-supabase';

// ───────── mocks ─────────
const state = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; email_confirmed_at: string | null },
  serverDb: null as unknown,
  adminDb: null as unknown,
  chain: null as null | ((address: string) => Promise<Result<CampaignOnChainState>>),
  lookup: null as null | ((hash: string) => Promise<unknown>),
}));

// `server-only` throws outside a React Server environment; stub it for route tests.
vi.mock('server-only', () => ({}));

vi.mock('@/lib/supabase/server', async () => ({
  createSupabaseServerClient: async () => state.serverDb,
  isSupabaseConfigured: (await import('@/lib/supabase/env')).isSupabaseConfigured,
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => state.adminDb,
}));
vi.mock('@/lib/midnight/server/read-state', () => ({
  readCampaignState: (a: string) => state.chain!(a),
}));
vi.mock('@/server/indexer/client', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/server/indexer/client')>();
  return {
    ...orig,
    lookupTransaction: (hash: string) => (state.lookup ? state.lookup(hash) : Promise.resolve({ ok: true, value: null })),
  };
});

class Db extends FakeSupabase {
  uploads: { path: string; bytes: Uint8Array; contentType?: string }[] = [];
  auth = { getUser: async () => ({ data: { user: state.user }, error: null }) };
  storage = {
    from: (_bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array, o: { contentType?: string }) => {
        this.uploads.push({ path, bytes, contentType: o.contentType });
        return { data: { path }, error: null };
      },
      remove: async () => ({ data: null, error: null }),
      download: async (path: string) => {
        const u = this.uploads.find((x) => x.path === path);
        return u ? { data: new Blob([u.bytes as BlobPart]), error: null } : { data: null, error: { name: 'NotFound' } };
      },
      createSignedUrl: async (path: string, expires: number) => ({ data: { signedUrl: `https://storage.test/${path}?exp=${expires}` }, error: null }),
    }),
  };
}

// ───────── fixtures ─────────
const U = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const ADMIN = U(1), ORG = U(2), R1 = U(3), R2 = U(4), R3 = U(5), BEN = U(6), CONTRIB = U(7), OUT = U(8);
const CID = U(100);
const K = (b: string) => b.repeat(32);
const ADDR = K('ad');
const TX = K('7e');
const TUSD = K('5d');

let db: Db;

function profile(id: string, role: string) {
  return { id, email: `${id}@x.org`, display_name: id.slice(-2), role, verification_status: 'unverified', created_at: '2026-11-01T00:00:00Z' };
}

function campaign(over: Record<string, unknown> = {}) {
  return {
    id: CID, slug: 'clinic-roof-abc123', title: 'Clinic roof repair', category: 'community', summary: 's', description: 'd',
    problem_statement: 'p', cover_image_url: null, organizer_id: ORG, organizer_name: 'Olga', organizer_bio: '',
    organizer_verification: 'verified', target_amount: '300', token_color: null, deadline: '2027-01-01T00:00:00+00:00',
    chain_campaign_id: K('c0'), contract_address: null, deploy_tx_hash: null, metadata_hash: null, app_status: 'draft',
    network: 'undeployed', budget: [], faq: [], organizer_key: null, admin_key: null, admin_profile_id: ADMIN, featured: false,
    created_at: '2026-11-01T00:00:00Z', ...over,
  };
}

function seed(status = 'draft', over: Record<string, unknown> = {}) {
  db.table('profiles').push(
    profile(ADMIN, 'admin'), profile(ORG, 'organizer'), profile(R1, 'reviewer'), profile(R2, 'reviewer'),
    profile(R3, 'reviewer'), profile(BEN, 'contributor'), profile(CONTRIB, 'contributor'), profile(OUT, 'reviewer'),
  );
  db.table('campaigns').push(campaign({ app_status: status, ...over }));
  for (const p of [0, 1, 2]) {
    db.table('milestones').push({
      id: U(200 + p), campaign_id: CID, position: p, title: `M${p}`, description: '', allocated_amount: '100',
      beneficiary_label: 'S', beneficiary_profile_id: BEN, beneficiary_key: null, evidence_requirements: ['Invoice'],
    });
  }
}

function signIn(id: string | null) {
  state.user = id ? { id, email: `${id}@x.org`, email_confirmed_at: '2026-11-01T00:00:00Z' } : null;
}

const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) as never });
const json = (body: unknown, headers: Record<string, string> = {}) =>
  ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }) as RequestInit;
async function call(res: Promise<Response> | Response) {
  const r = await res;
  return { status: r.status, body: (await r.json()) as Record<string, any>, headers: r.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
  vi.stubEnv('ADMIN_EMAILS', '');
  vi.stubEnv('NEXT_PUBLIC_TUSD_ADDRESS', TUSD);
  db = new Db();
  state.serverDb = db;
  state.adminDb = db;
  state.user = null;
  state.chain = null;
  state.lookup = null;
});

const future = new Date(Date.now() + 30 * 86400_000).toISOString();
const draft = {
  title: 'Clinic roof repair', category: 'community', summary: 'Fix it.', description: '', problemStatement: '',
  targetAmount: '300', deadline: future, budget: [], faq: [], organizerName: 'Olga', organizerBio: '',
  milestones: [0, 1, 2].map((p) => ({ position: p, title: `M${p}`, description: '', allocatedAmount: '100', evidenceRequirements: [], beneficiaryLabel: '' })),
};

// ───────── tests ─────────
describe('Supabase not configured', () => {
  it('API routes answer 503 SUPABASE_NOT_CONFIGURED', async () => {
    state.serverDb = null;
    state.adminDb = null;
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const list = await import('@/app/api/campaigns/route');
    const r1 = await call(list.GET(new Request('http://t/api/campaigns')));
    expect(r1.status).toBe(503);
    expect(r1.body.error.code).toBe('SUPABASE_NOT_CONFIGURED');
    const r2 = await call(list.POST(new Request('http://t/api/campaigns', json(draft))));
    expect(r2.status).toBe(503);
    const me = await import('@/app/api/me/route');
    expect((await call(me.GET())).status).toBe(503);
  });

  it('the repository reports configured=false and returns empty results (no fake data)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const { getRepository } = await import('@/server/repository');
    const repo = getRepository();
    expect(repo.configured).toBe(false);
    expect(await repo.listPublicCampaigns({})).toEqual({ items: [], total: 0 });
    expect(await repo.getCampaignBySlug('anything')).toBeNull();
    expect(await repo.listAuditEvents()).toEqual([]);
  });
});

describe('auth', () => {
  it('401 when signed out, 403 for the wrong role, admin satisfies any role', async () => {
    seed();
    const { POST } = await import('@/app/api/campaigns/route');
    expect((await call(POST(new Request('http://t', json(draft))))).status).toBe(401);
    const review = await import('@/app/api/campaigns/[id]/review/route');
    signIn(CONTRIB);
    const r = await call(review.POST(new Request('http://t', json({ decision: 'reject', note: 'no' })), ctx({ id: CID })));
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
    signIn(ADMIN);
    expect((await call(POST(new Request('http://t', json(draft))))).status).toBe(201);
  });

  it('a contributor who creates a first draft becomes an organizer (audited); organizers stay organizers', async () => {
    seed();
    const { POST } = await import('@/app/api/campaigns/route');
    signIn(CONTRIB);
    const r = await call(POST(new Request('http://t', json(draft))));
    expect(r.status).toBe(201);
    expect(r.body.campaign.organizerId).toBe(CONTRIB);
    expect(db.table('profiles').find((p) => p.id === CONTRIB)!.role).toBe('organizer');
    expect(db.table('audit_events').filter((e) => e.event_type === 'profile.became_organizer')).toHaveLength(1);
    expect((await call(POST(new Request('http://t', json(draft))))).status).toBe(201);
    expect(db.table('audit_events').filter((e) => e.event_type === 'profile.became_organizer')).toHaveLength(1);
    signIn(R1); // reviewers keep their role
    expect((await call(POST(new Request('http://t', json(draft))))).status).toBe(201);
    expect(db.table('profiles').find((p) => p.id === R1)!.role).toBe('reviewer');
  });

  it('ADMIN_EMAILS promotes a confirmed user (and only a confirmed one)', async () => {
    seed();
    vi.stubEnv('ADMIN_EMAILS', `Someone@else.org, ${CONTRIB}@x.org`);
    const { requireUser } = await import('@/server/auth');
    state.user = { id: CONTRIB, email: `${CONTRIB}@x.org`, email_confirmed_at: null };
    await expect(requireUser(['admin'])).rejects.toMatchObject({ status: 403 });
    signIn(CONTRIB);
    const u = await requireUser(['admin']);
    expect(u.profile.role).toBe('admin');
    expect(db.table('audit_events').some((e) => e.event_type === 'profile.admin_bootstrap')).toBe(true);
  });
});

describe('POST /api/campaigns', () => {
  it('validates the body (400) and rejects malformed JSON', async () => {
    seed();
    signIn(ORG);
    const { POST } = await import('@/app/api/campaigns/route');
    const bad = await call(POST(new Request('http://t', json({ ...draft, targetAmount: '301' }))));
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    const malformed = await call(POST(new Request('http://t', { method: 'POST', body: '{nope' })));
    expect(malformed.body.error.code).toBe('INVALID_JSON');
  });

  it('creates a draft with a server-assigned 32-byte campaign id and slug', async () => {
    seed();
    signIn(ORG);
    const { POST } = await import('@/app/api/campaigns/route');
    const r = await call(POST(new Request('http://t', json({ ...draft, chainCampaignId: K('00') }))));
    // unknown keys are stripped by zod; the server always assigns the id
    expect(r.status).toBe(201);
    expect(r.body.campaign.appStatus).toBe('draft');
    expect(r.body.campaign.chainCampaignId).toMatch(/^[0-9a-f]{64}$/);
    expect(r.body.campaign.chainCampaignId).not.toBe(K('00'));
    expect(r.body.campaign.slug).toMatch(/^clinic-roof-repair-[0-9a-f]{6}$/);
    expect(db.table('milestones').filter((m) => m.campaign_id === r.body.campaign.id)).toHaveLength(3);
  });
});

describe('PATCH /api/campaigns/[id]', () => {
  it('only the organizer, only while editable', async () => {
    seed('draft');
    const { PATCH } = await import('@/app/api/campaigns/[id]/route');
    const req = () => new Request('http://t', { ...json({ title: 'Clinic roof repair, phase 2', deadline: future }), method: 'PATCH' });
    signIn(OUT);
    expect((await call(PATCH(req(), ctx({ id: CID })))).status).toBe(403);
    signIn(ORG);
    const ok = await call(PATCH(req(), ctx({ id: CID })));
    expect(ok.status).toBe(200);
    expect(ok.body.campaign.title).toBe('Clinic roof repair, phase 2');
    db.table('campaigns')[0]!.app_status = 'submitted';
    expect((await call(PATCH(req(), ctx({ id: CID })))).status).toBe(409);
    expect((await call(PATCH(req(), ctx({ id: 'not-a-uuid' })))).status).toBe(404);
  });
});

describe('POST /api/campaigns/[id]/review', () => {
  it('admin only; approval needs 3 distinct reviewers who are not the organizer', async () => {
    seed('submitted');
    const { POST } = await import('@/app/api/campaigns/[id]/review/route');
    const body = (ids: string[]) => new Request('http://t', json({ decision: 'approve', reviewerProfileIds: ids }));
    signIn(ORG);
    expect((await call(POST(body([R1, R2, R3]), ctx({ id: CID })))).status).toBe(403);
    signIn(ADMIN);
    expect((await call(POST(body([R1, R1, R3]), ctx({ id: CID })))).status).toBe(400);
    db.table('profiles').find((p) => p.id === ORG)!.role = 'reviewer';
    const selfReview = await call(POST(body([R1, R2, ORG]), ctx({ id: CID })));
    expect(selfReview.status).toBe(422);
    expect(selfReview.body.error.message).toMatch(/organizer/);
    expect((await call(POST(body([R1, R2, BEN]), ctx({ id: CID })))).status).toBe(422);
    const ok = await call(POST(body([R1, R2, R3]), ctx({ id: CID })));
    expect(ok.status).toBe(200);
    expect(ok.body.campaign.appStatus).toBe('approved');
    expect(db.table('reviewers').map((r) => [r.slot, r.reviewer_profile_id])).toEqual([[0, R1], [1, R2], [2, R3]]);
    expect((await call(POST(body([R1, R2, R3]), ctx({ id: CID })))).status).toBe(409);
  });
});

describe('POST /api/campaigns/[id]/keys', () => {
  it('only the assigned party registers; all 8 keys → ready_to_deploy', async () => {
    seed('approved');
    [R1, R2, R3].forEach((r, slot) => db.table('reviewers').push({ id: U(300 + slot), campaign_id: CID, slot, reviewer_profile_id: r, reviewer_commitment: null, status: 'invited' }));
    const { POST } = await import('@/app/api/campaigns/[id]/keys/route');
    const reg = (role: string, key: string, slot?: number) => POST(new Request('http://t', json({ role, publicKey: key, ...(slot !== undefined ? { slot } : {}) })), ctx({ id: CID }));

    signIn(R2);
    expect((await call(reg('reviewer', K('a0'), 0))).status).toBe(403);
    expect((await call(reg('organizer', K('a0')))).status).toBe(403);
    signIn(ORG);
    expect((await call(reg('admin', K('a0')))).status).toBe(403);
    expect((await call(reg('organizer', 'zz'))).status).toBe(400);
    const { zeroSecretRoleKey } = await import('@/server/chain-config');
    const zeroKey = await call(reg('organizer', await zeroSecretRoleKey('organizer', K('c0'))));
    expect(zeroKey.status).toBe(422);
    expect(zeroKey.body.error.message).toMatch(/empty secret/);

    expect((await call(reg('organizer', K('01')))).body.appStatus).toBe('approved');
    signIn(ADMIN);
    await reg('admin', K('02'));
    for (const [i, r] of [R1, R2, R3].entries()) {
      signIn(r);
      await reg('reviewer', K(`a${i}`), i);
    }
    signIn(R3);
    expect((await call(reg('reviewer', K('01'), 2))).status).toBe(409); // reuse of organizer key
    signIn(BEN);
    await reg('beneficiary', K('b0'), 0);
    await reg('beneficiary', K('b0'), 1); // same beneficiary may reuse its key
    const last = await call(reg('beneficiary', K('b0'), 2));
    expect(last.body).toEqual({ ok: true, appStatus: 'ready_to_deploy' });
    expect(db.table('campaigns')[0]!.app_status).toBe('ready_to_deploy');
  });
});

describe('deploy-params + deployment verification', () => {
  function seedReady() {
    seed('ready_to_deploy', { organizer_key: K('01'), admin_key: K('02') });
    [R1, R2, R3].forEach((r, slot) =>
      db.table('reviewers').push({ id: U(300 + slot), campaign_id: CID, slot, reviewer_profile_id: r, reviewer_commitment: K(`a${slot}`), status: 'key_registered' }),
    );
    db.table('milestones').forEach((m, i) => (m.beneficiary_key = K(`b${i}`)));
  }

  async function params() {
    const { GET } = await import('@/app/api/campaigns/[id]/deploy-params/route');
    return call(GET(new Request('http://t'), ctx({ id: CID })));
  }

  function chainFrom(p: Record<string, any>, over: Partial<CampaignOnChainState> = {}): CampaignOnChainState { // eslint-disable-line @typescript-eslint/no-explicit-any
    return {
      address: ADDR, network: 'undeployed', campaignId: p.campaignId, metadataCommitment: p.metadataCommitment, tokenColor: p.tokenColor,
      fundingTarget: BigInt(p.fundingTarget), deadline: p.deadline, reviewDeadline: p.reviewDeadline, organizerKey: p.organizerKey, adminKey: p.adminKey,
      reviewerKeys: p.reviewerKeys, status: 'FUNDING', totalRaised: 0n, releasedTotal: 0n, refundedTotal: 0n, contributionCount: 0,
      milestones: [0, 1, 2].map((i) => ({
        index: i, allocation: BigInt(p.allocations[i]), raised: 0n, status: 'LOCKED', openCoins: 0, evidenceHash: null,
        evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: p.beneficiaryKeys[i],
      })) as CampaignOnChainState['milestones'],
      votes: [], pot: [], spent: [], observedAtBlock: 500, ...over,
    };
  }

  it('deploy-params: admin only, bigints as strings, stores the metadata commitment', async () => {
    seedReady();
    signIn(ORG);
    expect((await params()).status).toBe(403);
    signIn(ADMIN);
    const r = await params();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ campaignId: K('c0'), fundingTarget: '300', allocations: ['100', '100', '100'], deadline: 1798761600 });
    // reviewDeadline = deadline + 90 days (default window); tokenColor = configured tUSD colour
    expect(r.body.reviewDeadline).toBe(1798761600 + 90 * 86400);
    const { configuredTokenColor } = await import('@/server/chain-config');
    expect(r.body.tokenColor).toBe(await configuredTokenColor());
    expect(r.body.tokenColor).toMatch(/^[0-9a-f]{64}$/);
    expect(db.table('campaigns')[0]!.review_deadline).toBe(new Date((1798761600 + 90 * 86400) * 1000).toISOString());
    expect(r.body.reviewerKeys).toEqual([K('a0'), K('a1'), K('a2')]);
    expect(db.table('campaigns')[0]!.metadata_hash).toBe(r.body.metadataCommitment);
  });

  it('deploy-params: 503 when tUSD is not configured for the network', async () => {
    seedReady();
    vi.stubEnv('NEXT_PUBLIC_TUSD_ADDRESS', '');
    signIn(ADMIN);
    const r = await params();
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('TUSD_NOT_CONFIGURED');
  });

  it('marks live only on an exact on-chain match', async () => {
    seedReady();
    signIn(ADMIN);
    const p = (await params()).body;
    const { POST } = await import('@/app/api/campaigns/[id]/deployment/route');
    const deploy = () => call(POST(new Request('http://t', json({ contractAddress: ADDR, txHash: TX })), ctx({ id: CID })));

    state.chain = async () => ({ ok: true, value: chainFrom(p, { reviewerKeys: [K('a0'), K('a1'), K('99')] }) });
    const bad = await deploy();
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe('CHAIN_MISMATCH');
    expect(bad.body.error.details.mismatches.map((m: { field: string }) => m.field)).toEqual(['reviewerKeys[2]']);
    expect(db.table('campaigns')[0]!.app_status).toBe('ready_to_deploy');

    state.chain = async () => ({ ok: true, value: chainFrom(p, { tokenColor: K('ee') }) });
    const wrongToken = await deploy();
    expect(wrongToken.status).toBe(409);
    expect(wrongToken.body.error.details.mismatches.map((m: { field: string }) => m.field)).toEqual(['tokenColor']);
    state.chain = async () => ({ ok: true, value: chainFrom(p, { reviewDeadline: p.reviewDeadline - 1 }) });
    expect((await deploy()).body.error.details.mismatches.map((m: { field: string }) => m.field)).toEqual(['reviewDeadline']);

    state.chain = async () => ({ ok: false, error: { code: 'NOT_FOUND', message: 'No contract at that address.' } });
    expect((await deploy()).status).toBe(404);
    state.chain = async () => ({ ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'down' } });
    expect((await deploy()).status).toBe(503);
    expect(db.table('campaigns')[0]!.app_status).toBe('ready_to_deploy');

    // exact match, deploy tx not indexed yet → live, deploy tx stays pending
    state.chain = async () => ({ ok: true, value: chainFrom(p) });
    const ok = await deploy();
    expect(ok.status).toBe(200);
    expect(ok.body.campaign).toMatchObject({ appStatus: 'live', contractAddress: ADDR, tokenColor: p.tokenColor });
    expect(db.table('transactions')).toEqual([expect.objectContaining({ tx_hash: TX, circuit_name: 'deploy' })]);
    expect(db.table('transactions')[0]).toMatchObject({ confirmation_status: 'pending', source: 'client' });
  });

  it('finalizes the deploy tx when the indexer shows it, rejects an unrelated tx', async () => {
    seedReady();
    signIn(ADMIN);
    const p = (await params()).body;
    state.chain = async () => ({ ok: true, value: chainFrom(p) });
    const { parseTransaction } = await import('@/server/indexer/client');
    state.lookup = async () => ({ ok: true, value: parseTransaction({ hash: TX, block: { height: 480, timestamp: 1 }, contractActions: [{ __typename: 'ContractCall', address: ADDR, entryPoint: 'mint' }], transactionResult: { status: 'SUCCESS' } }) });
    const { POST } = await import('@/app/api/campaigns/[id]/deployment/route');
    const deploy = () => call(POST(new Request('http://t', json({ contractAddress: ADDR, txHash: TX })), ctx({ id: CID })));
    expect((await deploy()).status).toBe(422);
    state.lookup = async () => ({ ok: true, value: parseTransaction({ hash: TX, block: { height: 480, timestamp: 1 }, contractActions: [{ __typename: 'ContractDeploy', address: ADDR }], transactionResult: { status: 'SUCCESS' } }) });
    expect((await deploy()).status).toBe(200);
    expect(db.table('transactions')[0]).toMatchObject({ confirmation_status: 'finalized', source: 'indexer', block_height: 480 });
  });
});

describe('GET /api/chain/state/[address]', () => {
  it('serializes bigints as strings with no-store; validates the address', async () => {
    state.chain = async (a) => ({
      ok: true,
      value: {
        address: a, network: 'undeployed', campaignId: K('c0'), metadataCommitment: K('11'), tokenColor: K('ee'), fundingTarget: 2n ** 100n,
        deadline: 1, reviewDeadline: 2, organizerKey: K('01'), adminKey: K('02'), reviewerKeys: [K('a0'), K('a1'), K('a2')], status: 'FUNDING',
        totalRaised: 5n, releasedTotal: 0n, refundedTotal: 0n, contributionCount: 1,
        milestones: [0, 1, 2].map((i) => ({ index: i, allocation: 1n, raised: 0n, status: 'LOCKED', openCoins: 0, evidenceHash: null, evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: K('b0') })) as CampaignOnChainState['milestones'],
        votes: [], pot: [{ nonce: K('ff'), value: 5n, milestone: 0, mtIndex: 3n }], spent: [], observedAtBlock: 9,
      },
    });
    const { GET } = await import('@/app/api/chain/state/[address]/route');
    const r = await call(GET(new Request('http://t'), ctx({ address: ADDR })));
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toMatch(/no-store/);
    expect(r.body.fundingTarget).toBe((2n ** 100n).toString());
    expect(r.body.pot[0].value).toBe('5');
    expect(r.body.tokenColor).toBe(K('ee'));
    expect(r.body.reviewDeadline).toBe(2);
    expect((await call(GET(new Request('http://t'), ctx({ address: 'xyz' })))).status).toBe(404);
    state.chain = async () => ({ ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'down' } });
    expect((await call(GET(new Request('http://t'), ctx({ address: ADDR })))).status).toBe(503);
  });
});

describe('POST /api/transactions', () => {
  it('validates, stores pending, is idempotent, and rate-limits', async () => {
    seed('live', { contract_address: ADDR, metadata_hash: K('11'), organizer_key: K('01'), admin_key: K('02') });
    const { POST } = await import('@/app/api/transactions/route');
    const send = (body: unknown, ip = '203.0.113.7') => call(POST(new Request('http://t', json(body, { 'x-forwarded-for': ip }))));
    const body = { campaignId: CID, txHash: TX, circuit: 'submitContribution', milestonePosition: 1 };
    expect((await send({ ...body, circuit: 'drain' })).status).toBe(400);
    expect((await send({ ...body, refundSecret: K('00') })).status).toBe(400);
    const a = await send(body);
    expect(a.status).toBe(201);
    expect(a.body.transaction).toMatchObject({ confirmationStatus: 'pending', txHash: TX, milestonePosition: 1 });
    const b = await send(body);
    expect(b.status).toBe(200);
    expect(db.table('transactions')).toHaveLength(1);
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await send(body, '198.51.100.9')).status;
    expect(last).toBe(429);
  });
});

describe('evidence', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
  function upload(bytes: Uint8Array, position = '0', name = 'receipt.png') {
    const fd = new FormData();
    fd.set('file', new File([bytes as BlobPart], name, { type: 'text/html' })); // declared type is ignored
    fd.set('position', position);
    return new Request('http://t', { method: 'POST', body: fd });
  }
  function seedLive() {
    seed('live', { contract_address: ADDR, metadata_hash: K('11'), organizer_key: K('01'), admin_key: K('02') });
    [R1, R2, R3].forEach((r, slot) => db.table('reviewers').push({ id: U(300 + slot), campaign_id: CID, slot, reviewer_profile_id: r, reviewer_commitment: K(`a${slot}`), status: 'key_registered' }));
  }

  it('upload: organizer only, magic bytes checked, sha256 server-side, private path', async () => {
    seedLive();
    const { POST } = await import('@/app/api/campaigns/[id]/evidence/route');
    signIn(OUT);
    expect((await call(POST(upload(png), ctx({ id: CID })))).status).toBe(403);
    signIn(ORG);
    const notMultipart = await call(POST(new Request('http://t', json({})), ctx({ id: CID })));
    expect(notMultipart.status).toBe(415);
    const html = await call(POST(upload(new TextEncoder().encode('<html><script>alert(1)</script>')), ctx({ id: CID })));
    expect(html.status).toBe(415);
    expect((await call(POST(upload(png, '3'), ctx({ id: CID })))).status).toBe(400);
    const ok = await call(POST(upload(png, '1', '../../Jane Doe receipt.html'), ctx({ id: CID })));
    expect(ok.status).toBe(201);
    expect(ok.body.evidence).toMatchObject({
      mimeType: 'image/png', position: 1, sizeBytes: png.length, submissionStatus: 'uploaded',
      sha256: createHash('sha256').update(png).digest('hex'), fileName: 'Jane Doe receipt.png',
    });
    expect(JSON.stringify(ok.body)).not.toMatch(/storage_path|storagePath/);
    expect(db.uploads[0]!.path).toMatch(new RegExp(`^${CID}/[0-9a-f-]{36}$`));
    expect(db.uploads[0]!.contentType).toBe('image/png');
  });

  it('rejects files over 10 MB by content-length before reading the body', async () => {
    seedLive();
    signIn(ORG);
    const { POST } = await import('@/app/api/campaigns/[id]/evidence/route');
    const req = new Request('http://t', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(11 * 1024 * 1024) }, body: 'x' });
    expect((await call(POST(req, ctx({ id: CID })))).status).toBe(413);
  });

  it('signed URL + loadEvidenceForAI: organizer/assigned reviewer/admin only; integrity checked', async () => {
    seedLive();
    signIn(ORG);
    const up = await import('@/app/api/campaigns/[id]/evidence/route');
    const ev = (await call(up.POST(upload(png), ctx({ id: CID })))).body.evidence;

    const { GET } = await import('@/app/api/evidence/[id]/url/route');
    signIn(OUT);
    expect((await call(GET(new Request('http://t'), ctx({ id: ev.id })))).status).toBe(404);
    signIn(R2);
    const url = await call(GET(new Request('http://t'), ctx({ id: ev.id })));
    expect(url.status).toBe(200);
    expect(url.body.expiresIn).toBe(300);
    expect(url.body.url).toMatch(/^https:\/\/storage\.test\//);

    const { loadEvidenceForAI } = await import('@/server/evidence-access');
    expect(await loadEvidenceForAI(ev.id, OUT)).toBeNull();
    expect(await loadEvidenceForAI(ev.id, CONTRIB)).toBeNull();
    expect(await loadEvidenceForAI('not-a-uuid', R1)).toBeNull();
    const got = await loadEvidenceForAI(ev.id, R1);
    expect(got?.record.id).toBe(ev.id);
    expect(got?.requirements).toEqual(['Invoice']);
    expect(Array.from(got!.bytes)).toEqual(Array.from(png));
    expect((await loadEvidenceForAI(ev.id, ADMIN))?.record.id).toBe(ev.id);
    db.uploads[0]!.bytes = new Uint8Array([...png, 0]);
    await expect(loadEvidenceForAI(ev.id, ORG)).rejects.toMatchObject({ status: 409 });
  });

  it('committed: only when the on-chain evidenceHash equals the file hash', async () => {
    seedLive();
    signIn(ORG);
    const up = await import('@/app/api/campaigns/[id]/evidence/route');
    const ev = (await call(up.POST(upload(png, '0'), ctx({ id: CID })))).body.evidence;
    const mk = (hash: string | null) =>
      ({
        ok: true,
        value: { milestones: [0, 1, 2].map((i) => ({ index: i, evidenceHash: i === 0 ? hash : null })) } as unknown as CampaignOnChainState,
      }) as Result<CampaignOnChainState>;
    const { POST } = await import('@/app/api/evidence/[id]/committed/route');
    const commit = () => call(POST(new Request('http://t', json({ txHash: TX })), ctx({ id: ev.id })));
    state.chain = async () => mk(K('99'));
    const bad = await commit();
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe('CHAIN_MISMATCH');
    state.chain = async () => mk(ev.sha256);
    signIn(R1);
    expect((await commit()).status).toBe(404);
    signIn(ORG);
    const ok = await commit();
    expect(ok.status).toBe(200);
    expect(ok.body.evidence).toMatchObject({ submissionStatus: 'committed_on_chain', commitTxHash: TX });
    expect(db.table('transactions')[0]).toMatchObject({ circuit_name: 'submitMilestoneEvidence', milestone_position: 0 });
    expect((await commit()).status).toBe(200); // idempotent
  });
});

describe('profiles', () => {
  it('GET /api/me returns the profile; admin cannot demote themselves', async () => {
    seed();
    signIn(ORG);
    const me = await import('@/app/api/me/route');
    expect((await call(me.GET())).body.profile).toMatchObject({ id: ORG, role: 'organizer' });
    const adm = await import('@/app/api/admin/profiles/[id]/route');
    expect((await call(adm.POST(new Request('http://t', json({ role: 'organizer' })), ctx({ id: R1 })))).status).toBe(403);
    signIn(ADMIN);
    expect((await call(adm.POST(new Request('http://t', json({ role: 'contributor' })), ctx({ id: ADMIN })))).status).toBe(409);
    expect((await call(adm.POST(new Request('http://t', json({})), ctx({ id: R1 })))).status).toBe(400);
    const ok = await call(adm.POST(new Request('http://t', json({ verificationStatus: 'verified' })), ctx({ id: ORG })));
    expect(ok.body.profile.verificationStatus).toBe('verified');
  });
});
