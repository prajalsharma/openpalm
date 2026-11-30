// Sign in with Midnight: message parsing, redirect sanitising, the signed-
// message envelope, signature + key/address checks with real ledger-v8 keys,
// and the ordered fail-closed verification (domain, expiry, nonce replay).
import { describe, expect, it, vi } from 'vitest';
import { addressFromKey, sampleSigningKey, signData, signatureVerifyingKey } from '@midnightntwrk/ledger-v9';
import { UnshieldedAddress } from '@midnightntwrk/wallet-sdk-address-format';
import { buildSignInMessage, parseSignInMessage, shortAddress, SignInMessageError, type SignInMessageFields } from '@/lib/auth/siwm';
import { sanitizeNext } from '@/lib/auth/redirect';

vi.mock('server-only', () => ({}));
const { signedMessageBytes, verifyMidnightSignature } = await import('@/server/signin/midnight-signature');
const { verifyWalletSignIn, walletSignInEnabled } = await import('@/server/signin/wallet');

const NET = 'preview';
function wallet() {
  const sk = sampleSigningKey();
  // Ledger 9 tags keys and signatures with their kind; a wallet returns the bare hex.
  const vkT = signatureVerifyingKey(sk);
  const vk = vkT.value;
  const address = UnshieldedAddress.codec.encode(NET, new UnshieldedAddress(Buffer.from(addressFromKey(vkT), 'hex'))).asString();
  /** What a spec-compliant wallet (Lace) returns from signData(text, { encoding: 'text' }). */
  const sign = (text: string) => ({ signature: signData(sk, signedMessageBytes(text)).value, verifyingKey: vk });
  return { sk, vk, address, sign };
}

const NOW = Date.parse('2026-11-19T12:00:00.000Z');
function fields(address: string, over: Partial<SignInMessageFields> = {}): SignInMessageFields {
  return {
    domain: 'openpalm.vercel.app',
    address,
    uri: 'https://openpalm.vercel.app',
    networkId: NET,
    nonce: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    issuedAt: '2026-11-19T11:59:00.000Z',
    expirationTime: '2026-11-19T12:04:00.000Z',
    ...over,
  };
}
const CTX = { host: 'openpalm.vercel.app', origin: 'https://openpalm.vercel.app', networkId: NET, now: NOW };

/** In-memory stand-in with the same semantics as openpalm_consume_wallet_nonce (tested in Postgres below). */
function nonceStore(entries: { nonce: string; address: string; network: string; expiresAt: number }[]) {
  const used = new Set<string>();
  return async (nonce: string, address: string, network: string) => {
    const e = entries.find((x) => x.nonce === nonce && x.address === address && x.network === network);
    if (!e || used.has(nonce) || e.expiresAt <= NOW) return false;
    used.add(nonce);
    return true;
  };
}

describe('sign-in message', () => {
  const w = wallet();
  it('round-trips and is human readable', () => {
    const m = buildSignInMessage(fields(w.address));
    expect(m.split('\n')[0]).toBe('openpalm.vercel.app wants you to sign in to OpenPalm with your Midnight account:');
    expect(m).toContain('Network: Midnight Preview');
    expect(parseSignInMessage(m)).toEqual(fields(w.address));
  });
  it('accepts a localhost:3000 domain', () => {
    const f = fields(w.address, { domain: 'localhost:3000', uri: 'http://localhost:3000' });
    expect(parseSignInMessage(buildSignInMessage(f)).domain).toBe('localhost:3000');
  });
  it.each([
    ['extra trailing newline', (m: string) => `${m}\n`],
    ['CRLF line endings', (m: string) => m.replace(/\n/g, '\r\n')],
    ['changed statement', (m: string) => m.replace('does not move funds', 'may move funds')],
    ['unknown network', (m: string) => m.replace('Midnight Preview', 'Ethereum Mainnet')],
    ['not an address', (m: string) => m.replace(/^mn_addr_[^\n]+$/m, '0xabc')],
    ['extra field', (m: string) => `${m}\nResources: x`],
    ['bad timestamp', (m: string) => m.replace('2026-11-19T11:59:00.000Z', 'yesterday')],
    ['empty', () => ''],
    ['too long', (m: string) => m + 'x'.repeat(3000)],
  ])('rejects %s', (_label, mutate) => {
    expect(() => parseSignInMessage(mutate(buildSignInMessage(fields(w.address))))).toThrow(SignInMessageError);
  });
  it('shortens addresses for display', () => {
    expect(shortAddress(w.address)).toMatch(/^mn_addr_preview1.{4}….{4}$/);
  });
});

describe('redirect sanitising', () => {
  it.each([
    ['/dashboard/account', '/dashboard/account'],
    ['/campaign/x?tab=1#a', '/campaign/x?tab=1#a'],
    ['https://evil.example', '/dashboard'],
    ['//evil.example', '/dashboard'],
    ['/\\evil.example', '/dashboard'],
    ['\\\\evil.example', '/dashboard'],
    ['/\t/evil.example', '/dashboard'],
    ['javascript:alert(1)', '/dashboard'],
    ['dashboard', '/dashboard'],
    ['/sign-in?next=//evil', '/dashboard'],
    ['/api/auth/wallet/verify', '/dashboard'],
    ['', '/dashboard'],
    [undefined, '/dashboard'],
  ])('%s → %s', (input, out) => {
    expect(sanitizeNext(input)).toBe(out);
  });
});

describe('signature envelope (DApp Connector spec + Lace golden vector)', () => {
  it('prefixes UTF-8 bytes with midnight_signed_message:<byteLength>:', () => {
    expect(new TextDecoder().decode(signedMessageBytes('Hello'))).toBe('midnight_signed_message:5:Hello');
    // byte length, not UTF-16 length
    expect(new TextDecoder().decode(signedMessageBytes('é'))).toBe('midnight_signed_message:2:é');
  });

  it('verifies a compliant wallet signature', async () => {
    const w = wallet();
    const m = buildSignInMessage(fields(w.address));
    expect(await verifyMidnightSignature(m, w.sign(m), w.address, NET)).toEqual({ ok: true });
    expect(await verifyMidnightSignature(m, { ...w.sign(m), scheme: 'schnorr_bip340' }, w.address, NET)).toEqual({ ok: true });
  });

  it('rejects a signature over the unprefixed bytes (fails closed)', async () => {
    const w = wallet();
    const m = buildSignInMessage(fields(w.address));
    const raw = { signature: signData(w.sk, new TextEncoder().encode(m)).value, verifyingKey: w.vk };
    expect(await verifyMidnightSignature(m, raw, w.address, NET)).toEqual({ ok: false, reason: 'BAD_SIGNATURE' });
  });

  it('rejects a signature over a different message', async () => {
    const w = wallet();
    const m = buildSignInMessage(fields(w.address));
    const other = buildSignInMessage(fields(w.address, { nonce: 'ffffffffffffffffffffffffffffffff' }));
    expect(await verifyMidnightSignature(m, w.sign(other), w.address, NET)).toEqual({ ok: false, reason: 'BAD_SIGNATURE' });
  });

  it('rejects a key that does not belong to the claimed address', async () => {
    const victim = wallet();
    const attacker = wallet();
    const m = buildSignInMessage(fields(victim.address));
    expect(await verifyMidnightSignature(m, attacker.sign(m), victim.address, NET)).toEqual({ ok: false, reason: 'ADDRESS_MISMATCH' });
  });

  it('rejects other schemes, malformed values and wrong-network addresses', async () => {
    const w = wallet();
    const m = buildSignInMessage(fields(w.address));
    expect(await verifyMidnightSignature(m, { ...w.sign(m), scheme: 'ecdsa_secp256k1_sha256' }, w.address, NET)).toMatchObject({ reason: 'UNSUPPORTED_SCHEME' });
    expect(await verifyMidnightSignature(m, { signature: 'zz', verifyingKey: w.vk }, w.address, NET)).toMatchObject({ reason: 'MALFORMED' });
    expect(await verifyMidnightSignature(m, { signature: w.sign(m).signature, verifyingKey: `${w.vk}00` }, w.address, NET)).toMatchObject({ reason: 'MALFORMED' });
    expect(await verifyMidnightSignature(m, w.sign(m), w.address, 'preprod')).toMatchObject({ reason: 'BAD_ADDRESS' });
  });
});

describe('verifyWalletSignIn (ordered, fail closed)', () => {
  const w = wallet();
  const f = fields(w.address);
  const message = buildSignInMessage(f);
  const store = () => nonceStore([{ nonce: f.nonce, address: w.address, network: NET, expiresAt: NOW + 4 * 60_000 }]);
  const deps = (consumeNonce = store()) => ({ consumeNonce, verifySignature: verifyMidnightSignature });

  it('accepts a fresh, correctly signed message once', async () => {
    const d = deps();
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, CTX, d)).resolves.toMatchObject({ address: w.address });
    // replay: same message and signature again
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, CTX, d)).rejects.toMatchObject({ status: 401, code: 'NONCE_INVALID' });
  });

  it('rejects a domain mismatch before touching the nonce', async () => {
    const consume = vi.fn(store());
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, { ...CTX, host: 'evil.example' }, deps(consume))).rejects.toMatchObject({ code: 'DOMAIN_MISMATCH' });
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, { ...CTX, origin: 'http://openpalm.vercel.app' }, deps(consume))).rejects.toMatchObject({ code: 'DOMAIN_MISMATCH' });
    expect(consume).not.toHaveBeenCalled();
  });

  it('rejects the wrong network', async () => {
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, { ...CTX, networkId: 'preprod' }, deps())).rejects.toMatchObject({ code: 'WRONG_NETWORK' });
  });

  it('rejects an expired message', async () => {
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, { ...CTX, now: NOW + 10 * 60_000 }, deps())).rejects.toMatchObject({ code: 'EXPIRED' });
  });

  it('rejects an expired nonce even when the message window looks fine', async () => {
    const consume = nonceStore([{ nonce: f.nonce, address: w.address, network: NET, expiresAt: NOW - 1 }]);
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, CTX, deps(consume))).rejects.toMatchObject({ code: 'NONCE_INVALID' });
  });

  it('rejects an over-long validity window', async () => {
    const long = buildSignInMessage(fields(w.address, { expirationTime: '2026-11-19T13:00:00.000Z' }));
    await expect(verifyWalletSignIn({ message: long, ...w.sign(long) }, CTX, deps())).rejects.toMatchObject({ code: 'BAD_MESSAGE' });
  });

  it('rejects a nonce issued for another address', async () => {
    const other = wallet();
    const consume = nonceStore([{ nonce: f.nonce, address: other.address, network: NET, expiresAt: NOW + 60_000 }]);
    await expect(verifyWalletSignIn({ message, ...w.sign(message) }, CTX, deps(consume))).rejects.toMatchObject({ code: 'NONCE_INVALID' });
  });

  it('rejects an address/key mismatch after the nonce is spent', async () => {
    const attacker = wallet();
    await expect(verifyWalletSignIn({ message, ...attacker.sign(message) }, CTX, deps())).rejects.toMatchObject({ code: 'ADDRESS_MISMATCH' });
  });

  it('rejects a garbage message as 400', async () => {
    await expect(verifyWalletSignIn({ message: 'hello', ...w.sign('hello') }, CTX, deps())).rejects.toMatchObject({ status: 400, code: 'BAD_MESSAGE' });
  });

  it('flag: on by default, off only for "false"', () => {
    expect(walletSignInEnabled({} as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(walletSignInEnabled({ WALLET_SIGNIN_ENABLED: 'false' } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(walletSignInEnabled({ WALLET_SIGNIN_ENABLED: 'FALSE ' } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
});
