// 0010_auth_identities.sql against real Postgres (PGlite): nonce lifecycle
// through openpalm_consume_wallet_nonce, identity uniqueness, and RLS / grants
// on both new tables.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, pgError, type Harness } from './harness';

let h: Harness;
let alice: string;
let bob: string;
const ADDR = 'mn_addr_preview1at9yfhfwj39635e4sd6nzl6tsua28ca0sqgv6pc72fxzzpk2k50scvr6rj';
const OTHER = 'mn_addr_preview1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';

beforeAll(async () => {
  h = await createHarness();
  alice = await h.createUser('alice@example.org');
  bob = await h.createUser('bob@example.org');
});
afterAll(() => h.close());

async function issue(nonce: string, address = ADDR, network = 'preview') {
  await h.asService((q) => q(`insert into public.openpalm_wallet_nonces (nonce, address, network) values ($1, $2, $3)`, [nonce, address, network]));
}
const consume = (nonce: string, address = ADDR, network = 'preview') =>
  h.asService(async (q) => (await q<{ ok: boolean }>(`select public.openpalm_consume_wallet_nonce($1, $2, $3) as ok`, [nonce, address, network]))[0]!.ok);

describe('wallet nonce lifecycle', () => {
  it('defaults to a 5-minute expiry set by the database clock', async () => {
    await issue('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1');
    const [r] = await h.sql<{ secs: number }>(
      `select extract(epoch from expires_at - created_at)::int as secs from public.openpalm_wallet_nonces where nonce = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1'`,
    );
    expect(r!.secs).toBe(300);
  });

  it('is single use', async () => {
    await issue('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2');
    expect(await consume('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2')).toBe(true);
    expect(await consume('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2')).toBe(false);
  });

  it('is bound to its address and network', async () => {
    await issue('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3');
    expect(await consume('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3', OTHER)).toBe(false);
    expect(await consume('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3', ADDR, 'preprod')).toBe(false);
    expect(await consume('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3')).toBe(true);
  });

  it('refuses an expired nonce', async () => {
    await h.sql(
      `insert into public.openpalm_wallet_nonces (nonce, address, network, created_at, expires_at)
       values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4', $1, 'preview', now() - interval '10 minutes', now() - interval '5 minutes')`,
      [ADDR],
    );
    expect(await consume('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4')).toBe(false);
  });

  it('refuses an unknown nonce', async () => {
    expect(await consume('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')).toBe(false);
  });

  it('rejects a long-lived or malformed nonce row', async () => {
    expect(
      await pgError(() =>
        h.sql(`insert into public.openpalm_wallet_nonces (nonce, address, network, expires_at) values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5', $1, 'preview', now() + interval '1 day')`, [ADDR]),
      ),
    ).toMatch(/openpalm_wallet_nonces_expiry/);
    expect(await pgError(() => issue('short'))).toMatch(/check constraint/);
  });

  it('purge removes only long-expired nonces', async () => {
    await h.sql(
      `insert into public.openpalm_wallet_nonces (nonce, address, network, created_at, expires_at)
       values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa6', $1, 'preview', now() - interval '3 days', now() - interval '3 days' + interval '5 minutes')`,
      [ADDR],
    );
    const n = await h.asService(async (q) => (await q<{ n: number }>(`select public.openpalm_purge_wallet_nonces() as n`))[0]!.n);
    expect(n).toBe(1);
    expect(await h.sql(`select 1 from public.openpalm_wallet_nonces where nonce = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1'`)).toHaveLength(1);
  });
});

describe('nonce table and functions: service role only', () => {
  it('anon and authenticated cannot read or write nonces', async () => {
    expect(await pgError(() => h.asAnon((q) => q(`select * from public.openpalm_wallet_nonces`)))).toMatch(/permission denied/);
    expect(await pgError(() => h.asUser(alice, (q) => q(`select * from public.openpalm_wallet_nonces`)))).toMatch(/permission denied/);
    expect(
      await pgError(() => h.asUser(alice, (q) => q(`insert into public.openpalm_wallet_nonces (nonce, address, network) values ('cccccccccccccccccccccccccccccccc', $1, 'preview')`, [ADDR]))),
    ).toMatch(/permission denied/);
  });
  it('anon and authenticated cannot call the consume or purge functions', async () => {
    await issue('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa7');
    expect(await pgError(() => h.asAnon((q) => q(`select public.openpalm_consume_wallet_nonce('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa7', $1, 'preview')`, [ADDR])))).toMatch(/permission denied/);
    expect(await pgError(() => h.asUser(alice, (q) => q(`select public.openpalm_consume_wallet_nonce('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa7', $1, 'preview')`, [ADDR])))).toMatch(/permission denied/);
    expect(await pgError(() => h.asUser(alice, (q) => q(`select public.openpalm_purge_wallet_nonces()`)))).toMatch(/permission denied/);
    expect(await consume('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa7')).toBe(true);
  });
});

describe('openpalm_identities', () => {
  beforeAll(async () => {
    await h.asService((q) =>
      q(`insert into public.openpalm_identities (profile_id, provider, subject, label) values ($1, 'midnight', $2, 'a'), ($3, 'privy', 'did:privy:bob123456', 'X · @bob')`, [alice, ADDR, bob]),
    );
  });

  it('one identity → one profile: (provider, subject) is unique across profiles', async () => {
    expect(
      await pgError(() => h.asService((q) => q(`insert into public.openpalm_identities (profile_id, provider, subject) values ($1, 'midnight', $2)`, [bob, ADDR]))),
    ).toMatch(/openpalm_identities_provider_subject_key/);
    // the same subject under another provider is a different identity
    await h.asService((q) => q(`insert into public.openpalm_identities (profile_id, provider, subject) values ($1, 'privy', $2)`, [bob, ADDR]));
  });

  it('rejects unknown providers', async () => {
    expect(await pgError(() => h.asService((q) => q(`insert into public.openpalm_identities (profile_id, provider, subject) values ($1, 'github', 'x')`, [alice])))).toMatch(/check constraint/);
  });

  it('a user reads only their own identities', async () => {
    const mine = await h.asUser(alice, (q) => q<{ subject: string }>(`select subject from public.openpalm_identities`));
    expect(mine.map((r) => r.subject)).toEqual([ADDR]);
    const theirs = await h.asUser(bob, (q) => q<{ profile_id: string }>(`select profile_id from public.openpalm_identities`));
    expect(theirs.every((r) => r.profile_id === bob)).toBe(true);
  });

  it('anon reads nothing', async () => {
    expect(await pgError(() => h.asAnon((q) => q(`select * from public.openpalm_identities`)))).toMatch(/permission denied/);
  });

  it('users cannot link, edit or unlink identities directly', async () => {
    expect(
      await pgError(() => h.asUser(alice, (q) => q(`insert into public.openpalm_identities (profile_id, provider, subject) values ($1, 'privy', 'did:privy:alice0001')`, [alice]))),
    ).toMatch(/permission denied/);
    expect(await pgError(() => h.asUser(alice, (q) => q(`update public.openpalm_identities set label = 'x'`)))).toMatch(/permission denied/);
    expect(await pgError(() => h.asUser(alice, (q) => q(`delete from public.openpalm_identities`)))).toMatch(/permission denied/);
  });

  it('identities go with the profile', async () => {
    const carol = await h.createUser('carol@example.org');
    await h.asService((q) => q(`insert into public.openpalm_identities (profile_id, provider, subject) values ($1, 'privy', 'did:privy:carol0001')`, [carol]));
    await h.sql(`delete from auth.users where id = $1`, [carol]);
    expect(await h.sql(`select 1 from public.openpalm_identities where subject = 'did:privy:carol0001'`)).toHaveLength(0);
  });
});
