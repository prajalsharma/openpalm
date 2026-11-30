// /api/auth/* routes over an in-memory Supabase: wallet nonce → verify →
// session, Privy (SDK mocked), linking uniqueness, unlink rules, the magic
// link endpoint, CSRF/origin checks and rate limits.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addressFromKey, sampleSigningKey, signData, signatureVerifyingKey } from '@midnightntwrk/ledger-v9';
import { UnshieldedAddress } from '@midnightntwrk/wallet-sdk-address-format';
import { buildSignInMessage } from '@/lib/auth/siwm';
import { FakeSupabase } from './fake-supabase';

type AuthUser = { id: string; email: string; email_confirmed_at: string; user_metadata: Record<string, unknown>; new_email?: string };
const state = vi.hoisted(() => ({
  db: null as unknown,
  session: null as null | { id: string },
  privy: { verify: null as null | ((t: string) => Promise<{ user_id: string; app_id: string }>), user: null as unknown },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', async () => ({
  createSupabaseServerClient: async () => state.db,
  isSupabaseConfigured: (await import('@/lib/supabase/env')).isSupabaseConfigured,
}));
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdminClient: () => state.db }));
vi.mock('@privy-io/node', () => ({
  PrivyClient: class {
    constructor(readonly opts: { appId: string; appSecret: string }) {}
    utils() {
      return { auth: () => ({ verifyAccessToken: (t: string) => state.privy.verify!(t) }) };
    }
    users() {
      return { _get: async () => state.privy.user };
    }
  },
}));

class Db extends FakeSupabase {
  users: AuthUser[] = [];
  minted = new Map<string, string>();
  sessionsStarted: string[] = [];
  signOuts: string[] = [];
  otpSent: string[] = [];
  auth = {
    getUser: async () => ({ data: { user: state.session ? this.users.find((u) => u.id === state.session!.id) ?? null : null }, error: null }),
    signOut: async (o: { scope: string }) => {
      this.signOuts.push(o.scope);
      state.session = null;
      return { error: null };
    },
    signInWithOtp: async (o: { email: string }) => {
      this.otpSent.push(o.email);
      return { error: null };
    },
    updateUser: async (o: { email: string }) => {
      const u = this.users.find((x) => x.id === state.session?.id)!;
      u.new_email = o.email;
      return { data: { user: u }, error: null };
    },
    verifyOtp: async (o: { token_hash: string; type: string }) => {
      const email = this.minted.get(o.token_hash);
      if (!email || o.type !== 'magiclink') return { data: {}, error: { status: 403 } };
      this.minted.delete(o.token_hash);
      const u = this.users.find((x) => x.email === email)!;
      state.session = { id: u.id };
      this.sessionsStarted.push(u.id);
      return { data: { user: u }, error: null };
    },
    admin: {
      createUser: async (o: { email: string; user_metadata: Record<string, unknown> }) => {
        if (this.users.some((u) => u.email === o.email)) return { data: { user: null }, error: { status: 422, code: 'email_exists' } };
        const id = this.nextId();
        const u = { id, email: o.email, email_confirmed_at: '2026-11-19T00:00:00Z', user_metadata: o.user_metadata };
        this.users.push(u);
        this.table('profiles').push({ id, email: o.email, display_name: String(o.user_metadata.display_name ?? ''), role: 'contributor', verification_status: 'unverified' });
        return { data: { user: u }, error: null };
      },
      getUserById: async (id: string) => ({ data: { user: this.users.find((u) => u.id === id) ?? null }, error: null }),
      deleteUser: async (id: string) => {
        this.users = this.users.filter((u) => u.id !== id);
        return { error: null };
      },
      updateUserById: async (id: string, o: { email: string }) => {
        const u = this.users.find((x) => x.id === id)!;
        u.email = o.email;
        return { data: { user: u }, error: null };
      },
      generateLink: async (o: { type: string; email: string }) => {
        const hash = `h${this.minted.size}${Math.random().toString(16).slice(2)}`;
        this.minted.set(hash, o.email);
        return { data: { properties: { hashed_token: hash } }, error: null };
      },
    },
  };
  async rpc(name: string, args: Record<string, string>) {
    if (name === 'openpalm_purge_wallet_nonces') return { data: 0, error: null };
    if (name !== 'openpalm_consume_wallet_nonce') throw new Error(name);
    const row = this.table('openpalm_wallet_nonces').find(
      (r) => r.nonce === args.p_nonce && r.address === args.p_address && r.network === args.p_network && r.used_at == null && Date.parse(String(r.expires_at)) > Date.now(),
    );
    if (!row) return { data: false, error: null };
    row.used_at = new Date().toISOString();
    return { data: true, error: null };
  }
  constructor() {
    super();
    this.uniques.profiles = [['id']];
    this.uniques.openpalm_identities = [['provider', 'subject']];
    this.uniques.openpalm_wallet_nonces = [['nonce']];
    this.noId.add('profiles');
    this.noId.add('openpalm_wallet_nonces');
    this.defaults.openpalm_wallet_nonces = { used_at: null, expires_at: new Date(Date.now() + 5 * 60_000).toISOString() };
    this.defaults.openpalm_identities = { label: '', last_used_at: new Date().toISOString() };
  }
}

const ORIGIN = 'https://openpalm.vercel.app';
let db: Db;
let ipSeq = 0;
function req(path: string, body?: unknown, opts: { origin?: string | null; method?: string; ip?: string; contentType?: string } = {}) {
  const headers: Record<string, string> = { 'x-forwarded-for': opts.ip ?? `198.51.100.${ipSeq}` };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (body !== undefined) headers['content-type'] = opts.contentType ?? 'application/json';
  return new Request(`${ORIGIN}${path}`, { method: opts.method ?? 'POST', headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
async function call(r: Promise<Response>) {
  const res = await r;
  return { status: res.status, body: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function wallet() {
  const sk = sampleSigningKey();
  // Ledger 9 tags keys and signatures with their kind; a wallet returns the bare hex.
  const vkT = signatureVerifyingKey(sk);
  const vk = vkT.value;
  const address = UnshieldedAddress.codec.encode('preview', new UnshieldedAddress(Buffer.from(addressFromKey(vkT), 'hex'))).asString();
  return { sk, vk, address };
}
const prefixed = (t: string) => {
  const d = new TextEncoder().encode(t);
  return new Uint8Array([...new TextEncoder().encode(`midnight_signed_message:${d.length}:`), ...d]);
};

async function walletSignIn(w: ReturnType<typeof wallet>, intent: 'signin' | 'link' = 'signin', next?: string) {
  const nonceRoute = await import('@/app/api/auth/wallet/nonce/route');
  const verifyRoute = await import('@/app/api/auth/wallet/verify/route');
  const n = await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: w.address })));
  expect(n.status).toBe(200);
  const message = buildSignInMessage({ domain: 'openpalm.vercel.app', address: w.address, uri: ORIGIN, networkId: 'preview', nonce: n.body.nonce, issuedAt: n.body.issuedAt, expirationTime: n.body.expirationTime });
  const body = { message, signature: signData(w.sk, prefixed(message)).value, verifyingKey: w.vk, intent, next };
  return { res: await call(verifyRoute.POST(req('/api/auth/wallet/verify', body))), body, verifyRoute };
}

beforeEach(() => {
  vi.resetModules();
  ipSeq += 1;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
  vi.stubEnv('NEXT_PUBLIC_MIDNIGHT_NETWORK', 'preview');
  vi.stubEnv('WALLET_SIGNIN_ENABLED', '');
  vi.stubEnv('NEXT_PUBLIC_PRIVY_APP_ID', 'app-test');
  vi.stubEnv('PRIVY_APP_SECRET', 'secret-test');
  db = new Db();
  state.db = db;
  state.session = null;
  state.privy.verify = null;
  state.privy.user = null;
});
afterEach(() => vi.unstubAllEnvs());

describe('Sign in with Midnight routes', () => {
  it('signs in: creates one account with a synthetic email, links the address, starts a session', async () => {
    const w = wallet();
    const { res } = await walletSignIn(w, 'signin', '/dashboard/account');
    expect(res).toMatchObject({ status: 200, body: { redirectTo: '/dashboard/account' } });
    expect(db.users).toHaveLength(1);
    expect(db.users[0]!.email).toMatch(/^[0-9a-f]{24}@wallet\.openpalm\.invalid$/);
    expect(db.table('openpalm_identities')).toMatchObject([{ provider: 'midnight', subject: w.address, profile_id: db.users[0]!.id }]);
    expect(db.sessionsStarted).toEqual([db.users[0]!.id]);
    expect(db.table('audit_events').map((e) => e.event_type)).toContain('auth.sign_in');
    // nothing signature-related is stored
    expect(JSON.stringify(db.tables)).not.toContain(w.vk);
  });

  it('signs the same wallet into the same account next time', async () => {
    const w = wallet();
    await walletSignIn(w);
    state.session = null;
    const again = await walletSignIn(w);
    expect(again.res.status).toBe(200);
    expect(db.users).toHaveLength(1);
    expect(db.sessionsStarted).toEqual([db.users[0]!.id, db.users[0]!.id]);
  });

  it('rejects a replayed message and signature', async () => {
    const w = wallet();
    const { body, verifyRoute } = await walletSignIn(w);
    const replay = await call(verifyRoute.POST(req('/api/auth/wallet/verify', body)));
    expect(replay).toMatchObject({ status: 401, body: { error: { code: 'NONCE_INVALID' } } });
  });

  it('sanitises the redirect target', async () => {
    const { res } = await walletSignIn(wallet(), 'signin', '//evil.example/x');
    expect(res.body.redirectTo).toBe('/dashboard');
  });

  it('refuses cross-site and non-JSON requests', async () => {
    const nonceRoute = await import('@/app/api/auth/wallet/nonce/route');
    const w = wallet();
    expect((await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: w.address }, { origin: 'https://evil.example' })))).status).toBe(403);
    expect((await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: w.address }, { origin: null })))).status).toBe(403);
    expect((await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: w.address }, { contentType: 'text/plain' })))).status).toBe(415);
  });

  it('rejects a non-address and a wrong-network address at nonce time', async () => {
    const nonceRoute = await import('@/app/api/auth/wallet/nonce/route');
    expect((await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: 'not-an-address-at-all' })))).status).toBe(400);
    const sk = sampleSigningKey();
    const preprod = UnshieldedAddress.codec.encode('preprod', new UnshieldedAddress(Buffer.from(addressFromKey(signatureVerifyingKey(sk)), 'hex'))).asString();
    expect((await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: preprod })))).status).toBe(400);
  });

  it('rate-limits nonce requests per IP', async () => {
    const nonceRoute = await import('@/app/api/auth/wallet/nonce/route');
    const w = wallet();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: w.address }, { ip: '192.0.2.99' })))).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('is switched off by WALLET_SIGNIN_ENABLED=false', async () => {
    vi.stubEnv('WALLET_SIGNIN_ENABLED', 'false');
    const nonceRoute = await import('@/app/api/auth/wallet/nonce/route');
    expect(await call(nonceRoute.POST(req('/api/auth/wallet/nonce', { address: wallet().address })))).toMatchObject({ status: 503, body: { error: { code: 'WALLET_SIGNIN_DISABLED' } } });
  });
});

describe('linking: one person, one profile', () => {
  it('links a second wallet to the signed-in account', async () => {
    await walletSignIn(wallet());
    const owner = db.users[0]!.id;
    const second = wallet();
    const { res } = await walletSignIn(second, 'link');
    expect(res).toMatchObject({ status: 200, body: { linked: true } });
    expect(db.table('openpalm_identities').filter((r) => r.profile_id === owner)).toHaveLength(2);
    expect(db.users).toHaveLength(1);
  });

  it('refuses to link a wallet that already belongs to another account', async () => {
    const taken = wallet();
    await walletSignIn(taken); // account A
    state.session = null;
    await walletSignIn(wallet()); // account B, now signed in
    const { res } = await walletSignIn(taken, 'link');
    expect(res).toMatchObject({ status: 409, body: { error: { code: 'IDENTITY_IN_USE' } } });
  });

  it('linking needs a session', async () => {
    const { res } = await walletSignIn(wallet(), 'link');
    expect(res.status).toBe(401);
  });

  it('never removes the last sign-in method; removes others', async () => {
    await walletSignIn(wallet());
    const only = db.table('openpalm_identities')[0]!;
    const route = await import('@/app/api/auth/identities/[id]/route');
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    expect(await call(route.DELETE(req(`/api/auth/identities/${only.id}`, undefined, { method: 'DELETE' }), ctx(String(only.id))))).toMatchObject({ status: 409, body: { error: { code: 'LAST_METHOD' } } });
    await walletSignIn(wallet(), 'link');
    expect((await call(route.DELETE(req(`/api/auth/identities/${only.id}`, undefined, { method: 'DELETE' }), ctx(String(only.id))))).status).toBe(200);
    expect(db.table('openpalm_identities')).toHaveLength(1);
  });

  it('cannot remove someone else’s identity', async () => {
    await walletSignIn(wallet());
    await walletSignIn(wallet(), 'link');
    const theirs = db.table('openpalm_identities')[0]!;
    state.session = null;
    await walletSignIn(wallet());
    await walletSignIn(wallet(), 'link');
    const route = await import('@/app/api/auth/identities/[id]/route');
    const r = await call(route.DELETE(req(`/api/auth/identities/${theirs.id}`, undefined, { method: 'DELETE' }), { params: Promise.resolve({ id: String(theirs.id) }) }));
    expect(r.status).toBe(404);
  });
});

describe('Privy sign-in (SDK mocked)', () => {
  const DID = 'did:privy:cm3abcdefghijk01';
  it('rejects an invalid token with one generic 401 and creates nothing', async () => {
    state.privy.verify = async () => {
      throw new Error('JWSSignatureVerificationFailed');
    };
    const route = await import('@/app/api/auth/privy/route');
    const r = await call(route.POST(req('/api/auth/privy', { accessToken: 'x'.repeat(40) })));
    expect(r).toMatchObject({ status: 401, body: { error: { code: 'PRIVY_TOKEN_INVALID' } } });
    expect(db.users).toHaveLength(0);
    expect(db.sessionsStarted).toHaveLength(0);
  });

  it('rejects a token minted for another Privy app', async () => {
    state.privy.verify = async () => ({ user_id: DID, app_id: 'someone-else' });
    const route = await import('@/app/api/auth/privy/route');
    expect((await call(route.POST(req('/api/auth/privy', { accessToken: 'x'.repeat(40) })))).status).toBe(401);
  });

  it('is hidden (503) when Privy is not configured', async () => {
    vi.stubEnv('PRIVY_APP_SECRET', '');
    const route = await import('@/app/api/auth/privy/route');
    expect((await call(route.POST(req('/api/auth/privy', { accessToken: 'x'.repeat(40) })))).status).toBe(503);
  });

  it('signs in with the verified email and joins an existing account with that email', async () => {
    // existing magic-link user
    await db.auth.admin.createUser({ email: 'ana@example.org', user_metadata: {} });
    state.privy.verify = async () => ({ user_id: DID, app_id: 'app-test' });
    state.privy.user = { id: DID, linked_accounts: [{ type: 'google_oauth', email: 'ana@example.org', name: 'Ana' }] };
    const route = await import('@/app/api/auth/privy/route');
    const r = await call(route.POST(req('/api/auth/privy', { accessToken: 'x'.repeat(40), next: '/review' })));
    expect(r).toMatchObject({ status: 200, body: { redirectTo: '/review' } });
    expect(db.users).toHaveLength(1);
    expect(db.table('openpalm_identities')).toMatchObject([{ provider: 'privy', subject: DID, label: 'Google · ana@example.org' }]);
  });

  it('uses a synthetic email when Privy has no verified email (X login)', async () => {
    state.privy.verify = async () => ({ user_id: DID, app_id: 'app-test' });
    state.privy.user = { id: DID, linked_accounts: [{ type: 'twitter_oauth', username: 'ana' }] };
    const route = await import('@/app/api/auth/privy/route');
    expect((await call(route.POST(req('/api/auth/privy', { accessToken: 'x'.repeat(40) })))).status).toBe(200);
    expect(db.users[0]!.email).toMatch(/@privy\.openpalm\.invalid$/);
    expect(db.table('profiles')[0]!.display_name).toBe('@ana');
  });
});

describe('email magic link endpoint', () => {
  it('sends the same reply for any address and rate-limits', async () => {
    const route = await import('@/app/api/auth/email/route');
    const a = await call(route.POST(req('/api/auth/email', { email: 'new@example.org' }, { ip: '192.0.2.50' })));
    expect(a).toEqual({ status: 200, body: { sent: true } });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await call(route.POST(req('/api/auth/email', { email: `p${i}@example.org` }, { ip: '192.0.2.50' })))).status);
    expect(statuses).toEqual([200, 200, 200, 200].map((s, i) => (i < 4 ? s : 429)));
    expect((await call(route.POST(req('/api/auth/email', { email: 'x@example.org' }, { ip: '192.0.2.50' })))).status).toBe(429);
  });

  it('refuses synthetic addresses and cross-site posts', async () => {
    const route = await import('@/app/api/auth/email/route');
    expect((await call(route.POST(req('/api/auth/email', { email: 'abc@wallet.openpalm.invalid' })))).status).toBe(400);
    expect((await call(route.POST(req('/api/auth/email', { email: 'a@example.org' }, { origin: 'https://evil.example' })))).status).toBe(403);
  });
});

describe('sign out everywhere', () => {
  it('revokes every session', async () => {
    await walletSignIn(wallet());
    const route = await import('@/app/api/auth/sign-out/route');
    expect((await call(route.POST(req('/api/auth/sign-out', { everywhere: true })))).status).toBe(200);
    expect(db.signOuts).toEqual(['global']);
  });
});
