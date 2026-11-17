// Offer fixtures for the indexer tests. Built OFFLINE with ledger-v8 through
// Agent 1's assembler: synthetic coins inserted into a local Zswap state, then
// mockProve() — the header says "proof" and every nullifier / root / delta is
// real ledger output, but the proofs DO NOT verify (no prover offline). Tests
// that need the LIVE path therefore set OFFER_VERIFY_PROOFS=false explicitly,
// and a separate test proves that verification rejects these mock proofs.
import {
  ZswapLocalState,
  ZswapSecretKeys,
  createShieldedCoinInfo,
  sampleRawTokenType,
  type QualifiedShieldedCoinInfo,
} from '@midnight-ntwrk/ledger-v8';
import { assemblePledgeOffer } from '@/lib/midnight/offers/build';
import { encodeOffer, offerIdOf, backingInputs, deserializeOffer } from '@/lib/midnight/offers/codec';

export const TUSD = sampleRawTokenType();
export const BRIDGE = sampleRawTokenType();
export const CLINIC = sampleRawTokenType();
export const SCHOOL = sampleRawTokenType();

function seed(n: number) {
  const s = new Uint8Array(32);
  s[31] = n;
  return s;
}

export interface Wallet {
  sk: ZswapSecretKeys;
  ls: ZswapLocalState;
  coins: QualifiedShieldedCoinInfo[];
}

export function wallet(values: bigint[], n = 7, color = TUSD): Wallet {
  const sk = ZswapSecretKeys.fromSeed(seed(n));
  let ls = new ZswapLocalState();
  for (const v of values) ls = ls.insertCoin(sk, createShieldedCoinInfo(color, v));
  return { sk, ls, coins: [...ls.coins] as QualifiedShieldedCoinInfo[] };
}

export interface PledgeFixture {
  bech32: string;
  bytes: Uint8Array;
  offerId: string;
  nullifiers: string[];
  roots: string[];
}

export function pledgeOffer(
  w: Wallet,
  coinIdx: number,
  opts: { want?: string; give?: bigint; wantAmount?: bigint; proven?: boolean; network?: string; giveColor?: string } = {},
): PledgeFixture {
  const tx = assemblePledgeOffer({
    networkId: (opts.network ?? 'preview') as 'preview',
    secretKeys: w.sk,
    localState: w.ls,
    coin: w.coins[coinIdx]!,
    giveColor: opts.giveColor ?? TUSD,
    giveAmount: opts.give ?? 100n,
    wantColor: opts.want ?? BRIDGE,
    wantAmount: opts.wantAmount ?? opts.give ?? 100n,
  });
  const out = opts.proven === false ? tx : tx.mockProve();
  const bytes = out.serialize();
  const inputs = backingInputs(deserializeOffer(bytes).tx);
  return {
    bech32: encodeOffer(bytes),
    bytes,
    offerId: offerIdOf(bytes),
    nullifiers: inputs.map((i) => i.nullifier),
    roots: inputs.map((i) => i.root!).filter(Boolean),
  };
}
