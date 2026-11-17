// Pledge Offer File builder (node, SDK wallet). A pledge is a proven,
// deliberately imbalanced Zswap-only transaction in segment 0:
//   input  : one specific backing coin of the funding colour (spent by the giver)
//   output : self-addressed allocation-token coin  (the WANT, unminted until settle)
//   output : self-addressed change of the funding colour (if coin > give)
// No intent, no contract call, no DUST: the settler balances fees (payFees:false
// semantics). The same backing coin may back many offers; they share one
// nullifier, so at most one can ever land on chain.
import {
  Transaction,
  ZswapOffer,
  ZswapOutput,
  createShieldedCoinInfo,
  type QualifiedShieldedCoinInfo,
  type UnprovenTransaction,
  type ZswapLocalState,
  type ZswapSecretKeys,
} from '@midnight-ntwrk/ledger-v8';
import type { Hex, NetworkId } from '@/lib/chain/types';
import type { CampaignTerms, PledgeReceipt } from '@/types/offers';
import { decodeOffer, deriveLegs, encodeOffer, toDecodedOffer, type DecodedOfferWithTx } from './codec';
import type { Prover } from './prover';

export const SEGMENT = 0;

export interface AssembleArgs {
  networkId: NetworkId;
  secretKeys: ZswapSecretKeys;
  localState: ZswapLocalState;
  coin: QualifiedShieldedCoinInfo;
  giveColor: Hex;
  giveAmount: bigint;
  wantColor: Hex;
  wantAmount: bigint;
}

/** Pure: build the UNPROVEN pledge offer and check its own deltas. */
export function assemblePledgeOffer(a: AssembleArgs): UnprovenTransaction {
  if (a.giveAmount <= 0n || a.wantAmount <= 0n) throw new Error('give and want must be > 0');
  if (a.coin.type !== a.giveColor) throw new Error('backing coin is not of the funding colour');
  if (a.coin.value < a.giveAmount) throw new Error(`backing coin worth ${a.coin.value} < give ${a.giveAmount}`);
  if (a.wantColor === a.giveColor) throw new Error('want colour must differ from give colour');
  const { coinPublicKey: cpk, encryptionPublicKey: epk } = a.secretKeys;
  // spend() returns [newLocalState, input]; we deliberately discard the new
  // state: the coin stays spendable locally so it can back further offers.
  const [, input] = a.localState.spend(a.secretKeys, a.coin, SEGMENT);
  let legs = ZswapOffer.fromInput(input).merge(
    ZswapOffer.fromOutput(ZswapOutput.new(createShieldedCoinInfo(a.wantColor, a.wantAmount), SEGMENT, cpk, epk)),
  );
  const change = a.coin.value - a.giveAmount;
  if (change > 0n) {
    legs = legs.merge(ZswapOffer.fromOutput(ZswapOutput.new(createShieldedCoinInfo(a.giveColor, change), SEGMENT, cpk, epk)));
  }
  const tx = Transaction.fromParts(a.networkId, legs);
  const { gives, wants } = deriveLegs(tx);
  if (gives.length !== 1 || gives[0]!.token !== a.giveColor.toLowerCase() || gives[0]!.amount !== a.giveAmount) {
    throw new Error(`self-check: give leg ${JSON.stringify(gives, (_k, v) => (typeof v === 'bigint' ? `${v}` : v))}`);
  }
  if (wants.length !== 1 || wants[0]!.token !== a.wantColor.toLowerCase() || wants[0]!.amount !== a.wantAmount) {
    throw new Error('self-check: want leg mismatch');
  }
  return tx;
}

/** Default backing coin: smallest coin of `color` worth ≥ `min`, else the one whose nonce is given. */
export function chooseBackingCoin(
  coins: readonly QualifiedShieldedCoinInfo[],
  color: Hex,
  min: bigint,
  nonce?: Hex,
): QualifiedShieldedCoinInfo {
  if (nonce) {
    const c = coins.find((x) => x.nonce.toLowerCase() === nonce.toLowerCase());
    if (!c) throw new Error(`no spendable coin with nonce ${nonce.slice(0, 12)}…`);
    return c;
  }
  const ok = coins.filter((c) => c.type === color && c.value >= min).sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  if (!ok[0]) throw new Error(`no single coin of the funding colour worth ≥ ${min}`);
  return ok[0];
}

export interface PledgeWallet {
  networkId: NetworkId;
  secretKeys: ZswapSecretKeys;
  /** Current local Zswap state + spendable coins (from the synced SDK wallet). */
  snapshot(): Promise<{ localState: ZswapLocalState; coins: readonly QualifiedShieldedCoinInfo[] }>;
}

export interface BuildPledgeArgs {
  terms: Pick<CampaignTerms, 'campaignId' | 'fundingColor' | 'allocation'> & { network?: NetworkId };
  giveAmount: bigint;
  wantAmount: bigint;
  /** Nonce of the coin to spend; default smallest coin ≥ give. */
  backingCoin?: Hex;
  campaignSlug?: string;
}

export interface BuiltPledge {
  bech32: string;
  decoded: DecodedOfferWithTx;
  receipt: PledgeReceipt;
  backingCoinNonce: Hex;
  provingMs: number;
}

export async function buildPledgeOffer(w: PledgeWallet, prover: Prover, a: BuildPledgeArgs): Promise<BuiltPledge> {
  const { localState, coins } = await w.snapshot();
  const giveColor = a.terms.fundingColor.toLowerCase();
  const wantColor = a.terms.allocation.color.toLowerCase();
  const coin = chooseBackingCoin(coins, giveColor, a.giveAmount, a.backingCoin);
  const unproven = assemblePledgeOffer({
    networkId: w.networkId,
    secretKeys: w.secretKeys,
    localState,
    coin,
    giveColor,
    giveAmount: a.giveAmount,
    wantColor,
    wantAmount: a.wantAmount,
  });
  const { tx: proven, ms } = await prover.proveTimed(unproven);
  const bytes = proven.serialize();
  const bech32 = encodeOffer(bytes);
  const decoded = decodeOffer(bech32, { network: w.networkId });
  const plain = toDecodedOffer(decoded);
  const receipt: PledgeReceipt = {
    offerId: plain.offerId,
    campaignId: a.terms.campaignId,
    campaignSlug: a.campaignSlug ?? '',
    network: w.networkId,
    give: plain.gives[0]!,
    want: plain.wants[0]!,
    inputNullifiers: plain.inputs.map((i) => i.nullifier),
    bech32,
    createdAt: new Date().toISOString(),
    publishedAt: null,
  };
  return { bech32, decoded, receipt, backingCoinNonce: coin.nonce, provingMs: ms };
}
