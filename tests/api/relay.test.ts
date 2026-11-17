// POST /api/relay/attest: HTTP contract, allow-list, replay protection, audit.
// Real transactions are used where they can be built offline (pledge offers:
// unproven / value-moving). A PROVEN registry `attest` call cannot be built
// without the prover, so call-shaped transactions use a codec double that
// returns a ledger-shaped object for payloads tagged FAKE: — the allow-list
// logic under test is the same code path.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSupabase } from './fake-supabase';
import { pledgeOffer, wallet } from './offer-fixtures';

const K = (b: string) => b.repeat(32);
const REGISTRY = K('7a');

type Action = { address?: string; entryPoint?: string | Uint8Array; kind?: string };
const fakes = vi.hoisted(() => new Map<string, { proof?: string; network?: string; actions: Action[]; zswap?: boolean; unshielded?: boolean }>());

vi.mock('@/lib/midnight/offers/codec', async (orig) => {
  const real = await orig<typeof import('@/lib/midnight/offers/codec')>();
  const key = (b: Uint8Array) => Buffer.from(b).toString('utf8');
  return {
    ...real,
    deserializeOffer: (bytes: Uint8Array) => {
      const f = fakes.get(key(bytes));
      if (!f) return real.deserializeOffer(bytes);
      const intent = {
        actions: f.actions.map((a) => (a.kind === 'deploy' ? { address: a.address } : { address: a.address, entryPoint: a.entryPoint })),
        guaranteedUnshieldedOffer: f.unshielded ? { inputs: [{}], outputs: [] } : undefined,
      };
      return {
        header: { proof: f.proof ?? 'proof', signature: 'signature', binding: 'binding', stage: 'proven-bound', version: 9, raw: '' },
        tx: { __fake: key(bytes), intents: new Map([[1, intent]]), guaranteedOffer: f.zswap ? { inputs: [{}], outputs: [], transients: [] } : undefined },
      };
    },
    detectNetwork: (tx: { __fake?: string }) => (tx.__fake ? (fakes.get(tx.__fake)!.network ?? 'preview') : real.detectNetwork(tx as never)),
  };
});

const state = vi.hoisted(() => ({ user: null as null | { id: string; email: string; email_confirmed_at: string }, db: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', async () => ({
  createSupabaseServerClient: async () => state.db,
  isSupabaseConfigured: (await import('@/lib/supabase/env')).isSupabaseConfigured,
}));
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdminClient: () => state.db }));

class Db extends FakeSupabase {
  auth = { getUser: async () => ({ data: { user: state.user }, error: null }) };
}

const U = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const ADMIN = U(1), ORG = U(2), REV = U(3), OTHER = U(4), CID = U(10);
let db: Db;
const signIn = (id: string | null) => (state.user = id ? { id, email: `${id}@x.org`, email_confirmed_at: '2026-11-01T00:00:00Z' } : null);
const fake = (name: string, spec: Parameters<typeof fakes.set>[1]) => {
  const key = `FAKE:${name}`.padEnd(48, '_'); // ≥ 64 hex chars, like any real payload
  fakes.set(key, spec);
  return Buffer.from(key).toString('hex');
};
const body = (tx: string, extra: Record<string, unknown> = {}) =>
  ({ method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' }, body: JSON.stringify({ campaignId: K('b1'), tx, ...extra }) }) as RequestInit;
async function call(res: Promise<Response>) {
  const r = await res;
  return { status: r.status, body: (await r.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
  vi.stubEnv('NEXT_PUBLIC_MIDNIGHT_NETWORK', 'preview');
  vi.stubEnv('ADMIN_EMAILS', '');
  db = new Db();
  state.db = db;
  signIn(null);
  for (const [id, role] of [[ADMIN, 'admin'], [ORG, 'organizer'], [REV, 'reviewer'], [OTHER, 'reviewer']] as const) {
    db.table('profiles').push({ id, email: null, display_name: 'x', role, verification_status: 'verified', created_at: '' });
  }
  db.table('campaigns').push({ id: CID, organizer_id: ORG, app_status: 'live', registry_address: REGISTRY, chain_campaign_id: K('b1') });
  db.table('reviewers').push({ id: U(20), campaign_id: CID, slot: 0, reviewer_profile_id: REV, reviewer_commitment: K('a0'), status: 'key_registered' });
});
afterEach(() => vi.unstubAllEnvs());

describe('checkRelayTransaction (allow-list)', () => {
  it('accepts only proven calls to the registry attest / submitEvidence', async () => {
    const { checkRelayTransaction } = await import('@/server/relay');
    const opts = { registryAddress: REGISTRY, network: 'preview' as const };
    const hexBytes = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
    const ok = checkRelayTransaction(hexBytes(fake('ok', { actions: [{ address: REGISTRY, entryPoint: Buffer.from('attest').toString('hex') }, { address: REGISTRY, entryPoint: 'submitEvidence' }] })), opts);
    expect(ok).toMatchObject({ ok: true, entryPoints: ['attest', 'submitEvidence'] });
    const cases: [string, Parameters<typeof fakes.set>[1], string][] = [
      ['settle', { actions: [{ address: REGISTRY, entryPoint: 'settle' }] }, 'ENTRY_POINT_NOT_ALLOWED'],
      ['withdraw', { actions: [{ address: REGISTRY, entryPoint: 'attest' }, { address: REGISTRY, entryPoint: 'withdraw' }] }, 'ENTRY_POINT_NOT_ALLOWED'],
      ['other', { actions: [{ address: K('66'), entryPoint: 'attest' }] }, 'WRONG_CONTRACT'],
      ['deploy', { actions: [{ kind: 'deploy', address: REGISTRY }] }, 'NOT_A_CALL'],
      ['none', { actions: [] }, 'NO_CONTRACT_CALL'],
      ['zswap', { actions: [{ address: REGISTRY, entryPoint: 'attest' }], zswap: true }, 'MOVES_VALUE'],
      ['unsh', { actions: [{ address: REGISTRY, entryPoint: 'attest' }], unshielded: true }, 'MOVES_VALUE'],
      ['net', { actions: [{ address: REGISTRY, entryPoint: 'attest' }], network: 'preprod' }, 'WRONG_NETWORK'],
      ['unproven', { actions: [{ address: REGISTRY, entryPoint: 'attest' }], proof: 'pre-proof' }, 'NOT_PROVEN'],
    ];
    for (const [name, spec, code] of cases) expect(checkRelayTransaction(hexBytes(fake(name, spec)), opts)).toMatchObject({ ok: false, code });
  });

  it('real transactions: a pledge offer moves value, an unproven one is refused, garbage is refused', async () => {
    const { checkRelayTransaction, decodeRelayPayload } = await import('@/server/relay');
    const opts = { registryAddress: REGISTRY, network: 'preview' as const };
    expect(checkRelayTransaction(pledgeOffer(wallet([250n]), 0).bytes, opts)).toMatchObject({ ok: false, code: 'MOVES_VALUE' });
    expect(checkRelayTransaction(pledgeOffer(wallet([250n]), 0, { proven: false }).bytes, opts)).toMatchObject({ ok: false, code: 'NOT_PROVEN' });
    expect(checkRelayTransaction(Uint8Array.from([1, 2, 3]), opts)).toMatchObject({ ok: false, code: 'BAD_TRANSACTION' });
    expect(decodeRelayPayload('zz', 'hex')).toBeNull();
    expect(decodeRelayPayload('AQID', 'base64')).toEqual(Uint8Array.from([1, 2, 3]));
  });
});

describe('POST /api/relay/attest', () => {
  it('requires a signed-in organizer, assigned reviewer or admin of that campaign', async () => {
    const { POST } = await import('@/app/api/relay/attest/route');
    const tx = fake('auth', { actions: [{ address: REGISTRY, entryPoint: 'attest' }] });
    expect((await call(POST(new Request('http://t', body(tx))))).status).toBe(401);
    signIn(OTHER); // a reviewer, but not on this campaign
    expect((await call(POST(new Request('http://t', body(tx))))).status).toBe(403);
  });

  it('refuses a disallowed transaction with 422 and audits the rejection (no payload stored)', async () => {
    signIn(REV);
    const { POST } = await import('@/app/api/relay/attest/route');
    const r = await call(POST(new Request('http://t', body(fake('bad', { actions: [{ address: REGISTRY, entryPoint: 'settle' }] })))));
    expect(r).toMatchObject({ status: 422, body: { error: { code: 'RELAY_REJECTED', details: { reason: 'ENTRY_POINT_NOT_ALLOWED' } } } });
    expect(db.table('audit_events').map((e) => e.event_type)).toEqual(['relay.rejected']);
    expect(db.table('relay_submissions')).toHaveLength(0);
  });

  it('503 when the platform wallet path is not wired; the attempt is logged as failed and can be retried', async () => {
    signIn(REV);
    const tx = fake('nosub', { actions: [{ address: REGISTRY, entryPoint: 'attest' }] });
    const { POST } = await import('@/app/api/relay/attest/route');
    expect((await call(POST(new Request('http://t', body(tx))))).body.error.code).toBe('RELAY_UNAVAILABLE');
    expect(db.table('relay_submissions')[0]).toMatchObject({ status: 'failed', entry_points: ['attest'] });

    const { registerRelaySubmitter } = await import('@/server/relay');
    const submitted: Uint8Array[] = [];
    registerRelaySubmitter({ submitSponsored: async (b) => (submitted.push(b), { txHash: K('9f'), blockHeight: null }) });
    const ok = await call(POST(new Request('http://t', body(tx))));
    expect(ok).toMatchObject({ status: 202, body: { status: 'submitted', txHash: K('9f'), entryPoints: ['attest'] } });
    expect(submitted).toHaveLength(1);
    // Replay of the same payload: answered from the log, never paid twice.
    const replay = await call(POST(new Request('http://t', body(tx))));
    expect(replay).toMatchObject({ status: 200, body: { replay: true, txHash: K('9f') } });
    expect(submitted).toHaveLength(1);
    expect(db.table('relay_submissions')).toHaveLength(1);
    expect(db.table('audit_events').find((e) => e.event_type === 'relay.submitted')).toMatchObject({ tx_hash: K('9f'), actor_id: REV });
  });

  it('organizer can relay submitEvidence; base64 encoding accepted; node rejection → 502 and failed row', async () => {
    signIn(ORG);
    const { registerRelaySubmitter } = await import('@/server/relay');
    registerRelaySubmitter({ submitSponsored: async () => { throw new Error('Invalid Transaction: insufficient dust'); } });
    const hex = fake('ev', { actions: [{ address: REGISTRY, entryPoint: 'submitEvidence' }] });
    const { POST } = await import('@/app/api/relay/attest/route');
    const r = await call(POST(new Request('http://t', body(Buffer.from(hex, 'hex').toString('base64'), { encoding: 'base64' }))));
    expect(r).toMatchObject({ status: 502, body: { error: { code: 'RELAY_FAILED' } } });
    expect(db.table('relay_submissions')[0]).toMatchObject({ status: 'failed', entry_points: ['submitEvidence'] });
  });

  it('rate-limits the relay (10 per 10 minutes per user)', async () => {
    signIn(REV);
    const { POST } = await import('@/app/api/relay/attest/route');
    for (let i = 0; i < 10; i++) await POST(new Request('http://t', body('00')));
    expect((await call(POST(new Request('http://t', body('00'))))).status).toBe(429);
  });
});
