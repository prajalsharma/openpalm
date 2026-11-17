// Offer File codec + builder unit tests. Pure: synthetic coins inserted into a
// local Zswap state, no network, no proof server. Proven-stage behaviour uses
// mockProve() (header-accurate, proofs do NOT verify) and, when present, a
// REAL WASM-proven fixture written by scripts/poc/01-build-offer.ts.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  Transaction,
  ZswapLocalState,
  ZswapOffer,
  ZswapOutput,
  ZswapSecretKeys,
  createShieldedCoinInfo,
  sampleRawTokenType,
  type QualifiedShieldedCoinInfo,
} from '@midnight-ntwrk/ledger-v8';
import { describe, expect, it } from 'vitest';
import {
  OfferCodecError,
  decodeOffer,
  deriveLegs,
  deserializeOffer,
  detectNetwork,
  encodeOffer,
  extractInputRoot,
  hasContractActions,
  inputNullifiers,
  isProvenShielded,
  offerBytes,
  offerIdOf,
  outputCommitments,
  parseOfferHeader,
  toDecodedOffer,
  verifyOfferProofs,
} from '@/lib/midnight/offers/codec';
import { assemblePledgeOffer, chooseBackingCoin } from '@/lib/midnight/offers/build';

const seed = (n: number) => {
  const s = new Uint8Array(32);
  s[31] = n;
  return s;
};
const sk = ZswapSecretKeys.fromSeed(seed(7));
const TUSD = sampleRawTokenType();
const BRIDGE = sampleRawTokenType();
const CLINIC = sampleRawTokenType();
const SCHOOL = sampleRawTokenType();

function walletWith(values: bigint[], color = TUSD) {
  let ls = new ZswapLocalState();
  for (const v of values) ls = ls.insertCoin(sk, createShieldedCoinInfo(color, v));
  return { ls, coins: [...ls.coins] as QualifiedShieldedCoinInfo[] };
}

function pledge(want = BRIDGE, give = 100n, wantAmt = 100n, coinValue = 250n) {
  const { ls, coins } = walletWith([coinValue]);
  return {
    tx: assemblePledgeOffer({
      networkId: 'preview',
      secretKeys: sk,
      localState: ls,
      coin: coins[0]!,
      giveColor: TUSD,
      giveAmount: give,
      wantColor: want,
      wantAmount: wantAmt,
    }),
    coin: coins[0]!,
    ls,
  };
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('header parsing', () => {
  it('reads the unproven / proven-unbound / proven-bound / erased stages', () => {
    const { tx } = pledge();
    expect(parseOfferHeader(tx.serialize()).stage).toBe('unproven');
    expect(parseOfferHeader(tx.mockProve().serialize()).stage).toBe('proven-bound');
    expect(parseOfferHeader(tx.eraseProofs().serialize()).stage).toBe('proof-erased');
    const fake = new TextEncoder().encode('midnight:transaction[v9](signature[v1],proof,embedded-fr[v1]):');
    const h = parseOfferHeader(fake);
    expect([h.stage, h.signature, h.proof, h.binding, h.version]).toEqual(['proven-unbound', 'signature', 'proof', 'pre-binding', 9]);
  });
  it('rejects non-transaction bytes', () => {
    expect(() => parseOfferHeader(new Uint8Array([1, 2, 3]))).toThrow(OfferCodecError);
  });
  it('deserializes each stage with the markers its header names', () => {
    const { tx } = pledge();
    for (const t of [tx, tx.mockProve(), tx.eraseProofs()]) {
      const b = t.serialize();
      const { tx: back } = deserializeOffer(b);
      expect(Buffer.from(back.serialize()).equals(Buffer.from(b))).toBe(true);
    }
  });
  it('documents the marker trap: fixed markers reject the other stage', () => {
    const { tx } = pledge();
    expect(() => Transaction.deserialize('signature', 'proof', 'binding', tx.serialize())).toThrow(/header tag/);
    expect(() => Transaction.deserialize('signature', 'proof', 'pre-binding', tx.mockProve().serialize())).toThrow(/header tag/);
  });
});

describe('legs, nullifiers, commitments', () => {
  it('derives give = coin - change and want = allocation amount', () => {
    const { tx } = pledge(BRIDGE, 100n, 7n, 250n);
    const { gives, wants } = deriveLegs(tx);
    expect(gives).toEqual([{ token: TUSD, amount: 100n, type: 'SHIELDED' }]);
    expect(wants).toEqual([{ token: BRIDGE, amount: 7n, type: 'SHIELDED' }]);
  });
  it('has no change output when the coin is exact', () => {
    const { tx } = pledge(BRIDGE, 100n, 1n, 100n);
    expect(outputCommitments(tx)).toHaveLength(1);
    expect(deriveLegs(tx).gives[0]!.amount).toBe(100n);
  });
  it('has one input nullifier and two output commitments with change', () => {
    const { tx } = pledge();
    expect(inputNullifiers(tx)).toHaveLength(1);
    expect(inputNullifiers(tx)[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(outputCommitments(tx)).toHaveLength(2);
    expect(hasContractActions(tx)).toBe(false);
    expect(tx.intents?.size ?? 0).toBe(0);
  });
  it('reads the network id embedded in the offer', () => {
    expect(detectNetwork(pledge().tx)).toBe('preview');
  });
  it('extracts the cited Merkle root as a 33-byte 0x73-prefixed run', () => {
    const { tx, ls } = pledge();
    const root = extractInputRoot(tx.guaranteedOffer!.inputs[0]!);
    expect(root).toMatch(/^73[0-9a-f]{64}$/);
    // the local tree root (bigint, field element) appears little-endian inside the run
    const le = Buffer.from(ls.merkleTreeRoot!.toString(16).padStart(64, '0'), 'hex').reverse().toString('hex');
    expect(root.slice(2)).toBe(le);
  });
});

describe('same coin, many offers', () => {
  it('three offers from one coin to three campaigns share one nullifier and have distinct ids', () => {
    const { ls, coins } = walletWith([300n]);
    const txs = [BRIDGE, CLINIC, SCHOOL].map((want) =>
      assemblePledgeOffer({ networkId: 'preview', secretKeys: sk, localState: ls, coin: coins[0]!, giveColor: TUSD, giveAmount: 100n, wantColor: want, wantAmount: 100n }),
    );
    const nulls = txs.map((t) => inputNullifiers(t)[0]);
    expect(new Set(nulls).size).toBe(1);
    const ids = txs.map((t) => offerIdOf(t.serialize()));
    expect(new Set(ids).size).toBe(3);
    expect(txs.map((t) => deriveLegs(t).wants[0]!.token)).toEqual([BRIDGE, CLINIC, SCHOOL]);
  });
  it('spending the coin elsewhere does not change the nullifier (it is H(coin, sk))', () => {
    const { ls, coins } = walletWith([300n]);
    const [, a] = ls.spend(sk, coins[0]!, 0);
    const [, b] = ls.spend(sk, coins[0]!, 0);
    expect(a.nullifier).toBe(b.nullifier);
  });
  it('a different coin gives a different nullifier', () => {
    const { ls, coins } = walletWith([300n, 300n]);
    const [, a] = ls.spend(sk, coins[0]!, 0);
    const [, b] = ls.spend(sk, coins[1]!, 0);
    expect(a.nullifier).not.toBe(b.nullifier);
  });
});

describe('bech32 + offerId', () => {
  it('round-trips bytes ↔ swapoffer1… and hashes raw bytes, not the string', () => {
    const b = pledge().tx.mockProve().serialize();
    const s = encodeOffer(b);
    expect(s.startsWith('swapoffer1')).toBe(true);
    expect(Buffer.from(offerBytes(s)).equals(Buffer.from(b))).toBe(true);
    expect(offerIdOf(b)).toBe(sha(b));
    expect(offerIdOf(b)).not.toBe(sha(new TextEncoder().encode(s)));
    expect(offerBytes(s.toUpperCase()).length).toBe(b.length);
  });
  it('is stable: re-encoding a decoded offer gives the same id and string', () => {
    const b = pledge().tx.mockProve().serialize();
    const d1 = decodeOffer(encodeOffer(b));
    const d2 = decodeOffer(d1.bech32);
    expect(d2.offerId).toBe(d1.offerId);
    expect(d2.bech32).toBe(d1.bech32);
    expect(d2.sizeBytes).toBe(b.length);
  });
  it('rejects bad HRP, bad checksum and mixed case', () => {
    const s = encodeOffer(pledge().tx.mockProve().serialize());
    expect(() => offerBytes('zswapoffer1qqqq')).toThrow(OfferCodecError);
    expect(() => offerBytes(s.slice(0, -1) + (s.endsWith('q') ? 'p' : 'q'))).toThrow(/bech32m/);
    expect(() => offerBytes('S' + s.slice(1))).toThrow(/Mixed-case/);
  });
});

describe('decodeOffer policy', () => {
  it('decodes a proven-stage pledge into the frozen DecodedOffer shape', () => {
    const b = pledge(CLINIC, 100n, 3n, 250n).tx.mockProve().serialize();
    const d = decodeOffer(b, { network: 'preview' });
    const plain = toDecodedOffer(d);
    expect(Object.keys(plain).sort()).toEqual(
      ['bech32', 'gives', 'inputs', 'network', 'offerId', 'outputCommitments', 'rawBytes', 'segment', 'sizeBytes', 'wants'].sort(),
    );
    expect(plain.inputs[0]!.root).toMatch(/^73/);
    expect(plain.wants[0]).toEqual({ token: CLINIC, amount: 3n, type: 'SHIELDED' });
    expect(d.header.stage).toBe('proven-bound');
    expect(isProvenShielded(b)).toBe(true);
  });
  it('rejects an unproven offer unless explicitly allowed', () => {
    const b = pledge().tx.serialize();
    expect(() => decodeOffer(b)).toThrow(expect.objectContaining({ code: 'NOT_PROVEN' }));
    expect(decodeOffer(b, { requireProven: false }).gives).toHaveLength(1);
    expect(isProvenShielded(b)).toBe(false);
  });
  it('rejects a proof-erased offer', () => {
    const b = pledge().tx.eraseProofs().serialize();
    expect(() => decodeOffer(b)).toThrow(expect.objectContaining({ code: 'PROOF_ERASED' }));
    expect(isProvenShielded(b)).toBe(false);
  });
  it('rejects give-only and want-only offers', () => {
    const { ls, coins } = walletWith([100n]);
    const [, input] = ls.spend(sk, coins[0]!, 0);
    const giveOnly = Transaction.fromParts('preview', ZswapOffer.fromInput(input)).mockProve().serialize();
    expect(() => decodeOffer(giveOnly)).toThrow(expect.objectContaining({ code: 'ONE_SIDED' }));
    const wantOnly = Transaction.fromParts(
      'preview',
      ZswapOffer.fromOutput(ZswapOutput.new(createShieldedCoinInfo(BRIDGE, 5n), 0, sk.coinPublicKey, sk.encryptionPublicKey)),
    )
      .mockProve()
      .serialize();
    // no input at all → NO_INPUT fires before the two-sided rule
    expect(() => decodeOffer(wantOnly)).toThrow(expect.objectContaining({ code: 'NO_INPUT' }));
  });
  it('rejects the wrong network', () => {
    const b = pledge().tx.mockProve().serialize();
    expect(() => decodeOffer(b, { network: 'preprod' })).toThrow(expect.objectContaining({ code: 'WRONG_NETWORK' }));
  });
  it('rejects oversized blobs before deserializing', () => {
    const b = pledge().tx.mockProve().serialize();
    expect(() => decodeOffer(b, { maxBytes: 1000 })).toThrow(expect.objectContaining({ code: 'TOO_LARGE' }));
  });
  it('rejects garbage bytes', () => {
    expect(() => decodeOffer(new Uint8Array(64))).toThrow(OfferCodecError);
  });
});

describe('proof verification', () => {
  it('rejects mock (non-verifying) proofs and unproven offers', () => {
    const { tx } = pledge();
    expect(verifyOfferProofs(tx, 'preview').ok).toBe(false);
    const r = verifyOfferProofs(tx.mockProve(), 'preview');
    expect(r.ok).toBe(false);
  });
  const fixture = path.join(__dirname, 'fixtures', 'wasm-proven-offer.bin');
  it.runIf(existsSync(fixture))('accepts a REAL WASM-proven offer and its legs decode', () => {
    const b = new Uint8Array(readFileSync(fixture));
    const d = decodeOffer(b, { network: 'preview' });
    expect(d.header.stage).toBe('proven-unbound');
    expect(d.gives).toHaveLength(1);
    expect(d.wants).toHaveLength(1);
    expect(verifyOfferProofs(d.tx, 'preview').ok).toBe(true);
  });
  it.runIf(existsSync(fixture))('a REAL proven offer with one flipped byte fails decode or verification', () => {
    const b = new Uint8Array(readFileSync(fixture));
    const bad = b.slice();
    const mid = Math.floor(bad.length / 2);
    bad[mid] = bad[mid]! ^ 0x01;
    let rejected = false;
    try {
      const d = decodeOffer(bad, { network: 'preview' });
      rejected = !verifyOfferProofs(d.tx, 'preview').ok;
    } catch {
      rejected = true;
    }
    expect(rejected).toBe(true);
  });
});

describe('builder guards', () => {
  const { ls, coins } = walletWith([50n, 120n, 400n]);
  const base = { networkId: 'preview' as const, secretKeys: sk, localState: ls, giveColor: TUSD, wantColor: BRIDGE, wantAmount: 1n };
  it('picks the smallest coin ≥ give by default and honours an explicit nonce', () => {
    expect(chooseBackingCoin(coins, TUSD, 100n).value).toBe(120n);
    const big = coins.find((c) => c.value === 400n)!;
    expect(chooseBackingCoin(coins, TUSD, 100n, big.nonce).value).toBe(400n);
    expect(() => chooseBackingCoin(coins, TUSD, 1000n)).toThrow(/no single coin/);
    expect(() => chooseBackingCoin(coins, TUSD, 1n, 'ff'.repeat(32))).toThrow(/no spendable coin/);
  });
  it('refuses a coin smaller than the give, the wrong colour, or want == give colour', () => {
    const small = coins.find((c) => c.value === 50n)!;
    expect(() => assemblePledgeOffer({ ...base, coin: small, giveAmount: 100n })).toThrow(/< give/);
    expect(() => assemblePledgeOffer({ ...base, coin: small, giveAmount: 10n, giveColor: BRIDGE })).toThrow(/funding colour/);
    expect(() => assemblePledgeOffer({ ...base, coin: small, giveAmount: 10n, wantColor: TUSD })).toThrow(/must differ/);
    expect(() => assemblePledgeOffer({ ...base, coin: small, giveAmount: 0n })).toThrow(/> 0/);
  });
});
