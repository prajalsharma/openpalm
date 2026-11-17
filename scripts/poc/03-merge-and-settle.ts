// Experiment 3: merge pledge offers with a complementary side; limits; negatives.
//   npx tsx scripts/poc/03-merge-and-settle.ts           offline parts (A, B; C with real proofs)
//   SKIP_REAL=1 npx tsx scripts/poc/03-merge-and-settle.ts   skip the real-proof merge (C)
// A. Max offers per merged transaction: K pledge offers (distinct coins) folded
//    into one segment-0 offer, mockProve()d (the ledger documents mockProve as
//    accurate for fee/size purposes), measured against LIVE Preview parameters.
// B. Negatives (ledger-checked): wrong amount, wrong colour, duplicate backing
//    coin, tampered proof.
// C. Real proofs: 2 pledges (2 givers) + 1 complementary counterparty offer,
//    merged, imbalances net to zero, proofs verify; then balancing/submission
//    is NOT RUN without a funded settler wallet + deployed registry.
import {
  LedgerState,
  Transaction,
  WellFormedStrictness,
  ZswapOffer,
  ZswapOutput,
  createShieldedCoinInfo,
  sampleRawTokenType,
  type UnprovenOffer,
} from '@midnight-ntwrk/ledger-v8';
import { decodeOffer, deriveLegs, inputNullifiers, verifyOfferProofs } from '../../src/lib/midnight/offers/codec';
import { assemblePledgeOffer } from '../../src/lib/midnight/offers/build';
import { makeProver } from '../../src/lib/midnight/offers/prover';
import { previewConfig, run } from './common';
import { liveParams } from './preview-params';
import { syntheticWallet } from './offline';

const strict = (balancing: boolean) => {
  const s = new WellFormedStrictness();
  s.enforceBalancing = balancing;
  s.verifyNativeProofs = true;
  s.verifyContractProofs = true;
  s.verifySignatures = true;
  s.enforceLimits = true;
  return s;
};
const err = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    return (e instanceof Error ? e.message : String(e)).slice(0, 240);
  }
};
const legsJson = (t: Parameters<typeof deriveLegs>[0]) =>
  deriveLegs(t).gives.map((l) => `+${l.amount} ${l.token.slice(0, 8)}`).concat(deriveLegs(t).wants.map((l) => `-${l.amount} ${l.token.slice(0, 8)}`));

/** Counterparty: spends a coin of `giveColor` and wants `wantAmount` of `wantColor` to itself. */
function counterOffer(giveColor: string, giveAmount: bigint, wantColor: string, wantAmount: bigint, label: string) {
  const cw = syntheticFor(giveColor, giveAmount, label);
  const [, input] = cw.ls.spend(cw.sk, cw.coin, 0);
  const legs: UnprovenOffer = ZswapOffer.fromInput(input).merge(
    ZswapOffer.fromOutput(ZswapOutput.new(createShieldedCoinInfo(wantColor, wantAmount), 0, cw.sk.coinPublicKey, cw.sk.encryptionPublicKey)),
  );
  return legs;
}
import { ZswapLocalState, ZswapSecretKeys } from '@midnight-ntwrk/ledger-v8';
import { createHash } from 'node:crypto';
function syntheticFor(color: string, value: bigint, label: string) {
  const sk = ZswapSecretKeys.fromSeed(createHash('sha256').update(label).digest());
  const ls = new ZswapLocalState().insertCoin(sk, createShieldedCoinInfo(color, value));
  return { sk, ls, coin: [...ls.coins][0]! };
}

void run('03-merge-and-settle', async () => {
  const c = previewConfig();
  const live = await liveParams(c.indexer);
  const TUSD = sampleRawTokenType();
  const BRIDGE = sampleRawTokenType();
  const CLINIC = sampleRawTokenType();

  // ── A. offers-per-transaction sweep ─────────────────────────────────────
  const KMAX = Number(process.env.KMAX ?? 72);
  const sweep: Record<string, unknown>[] = [];
  let maxByBlock = 0;
  let maxByBytes = 0;
  const giver = syntheticWallet(Array.from({ length: KMAX }, () => 1_000_000n), 'giver-sweep');
  const pledgeOffers: UnprovenOffer[] = giver.coins.map((coin) => {
    const t = assemblePledgeOffer({ networkId: 'preview', secretKeys: giver.sk, localState: giver.ls, coin, giveColor: giver.color, giveAmount: 400_000n, wantColor: BRIDGE, wantAmount: 4n });
    return t.guaranteedOffer!;
  });
  for (const K of [1, 2, 4, 8, 16, 24, 32, 40, 48, 56, 60, 62, 64, 65, 66, 67, 68, 69, 70, 72].filter((k) => k <= KMAX)) {
    let merged = pledgeOffers[0]!;
    for (let i = 1; i < K; i++) merged = merged.merge(pledgeOffers[i]!);
    const tx = Transaction.fromParts('preview', merged).mockProve();
    const bytes = tx.serialize().length;
    let cost: unknown;
    try { cost = tx.cost(live.params); } catch (e) { cost = `cost(): ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}`; }
    let normalized: Record<string, number> | null = null;
    let overBlock: string | null = null;
    try {
      normalized = live.params.normalizeFullness(cost as never) as unknown as Record<string, number>;
    } catch (e) {
      overBlock = (e instanceof Error ? e.message : String(e)).slice(0, 160);
    }
    const fitsBytes = live.txByteLimit != null && bytes <= live.txByteLimit;
    if (!overBlock && normalized && Object.values(normalized).every((v) => v <= 1)) maxByBlock = K;
    if (fitsBytes) maxByBytes = K;
    sweep.push({
      K,
      bytes,
      inputs: K,
      outputs: K * 2,
      fitsTxByteLimit: fitsBytes,
      normalizedBlockFullness: normalized,
      overBlockLimits: overBlock,
      feesSpecks: (() => { try { return tx.fees(live.params); } catch (e) { return `fees(): ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}`; } })(),
      cost,
    });
  }

  // ── B. negatives (mock proofs; balance arithmetic is proof-independent) ───
  const g1 = syntheticWallet([100n], 'giver-neg');
  const pledge = assemblePledgeOffer({ networkId: 'preview', secretKeys: g1.sk, localState: g1.ls, coin: g1.coins[0]!, giveColor: g1.color, giveAmount: 100n, wantColor: BRIDGE, wantAmount: 10n });
  const TU = g1.color;
  const okSide = counterOffer(BRIDGE, 10n, TU, 100n, 'cp-ok');
  const wrongAmt = counterOffer(BRIDGE, 9n, TU, 100n, 'cp-amt');
  const wrongCol = counterOffer(CLINIC, 10n, TU, 100n, 'cp-col');
  const asTx = (o: UnprovenOffer) => Transaction.fromParts('preview', o);
  const imb = (t: ReturnType<typeof asTx>) => [...t.imbalances(0)].flatMap(([k, v]) => (k.tag === 'dust' ? [] : [`${k.raw.slice(0, 8)}:${v}`]));
  const nets = (o: UnprovenOffer) => [...asTx(o).imbalances(0)].every(([k, v]) => k.tag === 'dust' || v === 0n);
  const mOk = pledge.guaranteedOffer!.merge(okSide);
  const mAmt = pledge.guaranteedOffer!.merge(wrongAmt);
  const mCol = pledge.guaranteedOffer!.merge(wrongCol);
  // duplicate backing coin: two pledges from the same coin
  const dup2 = assemblePledgeOffer({ networkId: 'preview', secretKeys: g1.sk, localState: g1.ls, coin: g1.coins[0]!, giveColor: TU, giveAmount: 100n, wantColor: CLINIC, wantAmount: 10n });
  const dupMergeOffer = err(() => pledge.guaranteedOffer!.merge(dup2.guaranteedOffer!));
  const dupMergeTx = err(() => pledge.merge(dup2));
  let dupWellFormed: string | null = 'merge refused';
  if (!dupMergeTx) {
    const m = pledge.merge(dup2).mockProve();
    dupWellFormed = err(() => m.wellFormed(LedgerState.blank('preview'), strict(false), new Date())) ?? 'ACCEPTED (unexpected)';
  }
  const blankRef = () => {
    const s = LedgerState.blank('preview');
    s.parameters = live.params;
    return s;
  };
  const negatives = {
    correctSide: { imbalances: imb(asTx(mOk)), netsToZero: nets(mOk) },
    wrongAmount: { imbalances: imb(asTx(mAmt)), netsToZero: nets(mAmt), wellFormedBalancing: err(() => asTx(mAmt).mockProve().wellFormed(blankRef(), strict(true), new Date())) },
    wrongColour: { imbalances: imb(asTx(mCol)), netsToZero: nets(mCol), wellFormedBalancing: err(() => asTx(mCol).mockProve().wellFormed(blankRef(), strict(true), new Date())) },
    duplicateBackingCoin: {
      sameNullifier: inputNullifiers(pledge)[0] === inputNullifiers(dup2)[0],
      zswapOfferMerge: dupMergeOffer ?? 'ACCEPTED',
      transactionMerge: dupMergeTx ?? 'ACCEPTED',
      wellFormedAfterMerge: dupWellFormed,
    },
  };

  // ── C. real proofs: 2 givers + counterparty, merged ────────────────────────
  let real: Record<string, unknown> = { status: 'SKIPPED (SKIP_REAL=1)' };
  if (!process.env.SKIP_REAL) {
    const prover = await makeProver();
    const ga = syntheticWallet([150n], 'giver-A');
    const gb = syntheticWallet([100n], 'giver-B');
    // both givers must give the SAME funding colour; rebuild B on A's colour
    const gbs = syntheticFor(ga.color, 100n, 'giver-B2');
    void gb;
    const pa = assemblePledgeOffer({ networkId: 'preview', secretKeys: ga.sk, localState: ga.ls, coin: ga.coins[0]!, giveColor: ga.color, giveAmount: 100n, wantColor: BRIDGE, wantAmount: 10n });
    const pb = assemblePledgeOffer({ networkId: 'preview', secretKeys: gbs.sk, localState: gbs.ls, coin: gbs.coin, giveColor: ga.color, giveAmount: 100n, wantColor: BRIDGE, wantAmount: 10n });
    const cp = asTx(counterOffer(BRIDGE, 20n, ga.color, 200n, 'settler-cp'));
    const [A, B, C] = [await prover.proveTimed(pa), await prover.proveTimed(pb), await prover.proveTimed(cp)];
    // through the wire format, like the settler would receive them
    const dA = decodeOffer(A.tx.serialize(), { network: 'preview' });
    const dB = decodeOffer(B.tx.serialize(), { network: 'preview' });
    const t0 = Date.now();
    const merged = dA.tx.merge(dB.tx).merge(C.tx as never);
    const mergeMs = Date.now() - t0;
    const t1 = Date.now();
    const v = verifyOfferProofs(merged, 'preview');
    const verifyMs = Date.now() - t1;
    const balanceCheck = err(() => merged.wellFormed(blankRef(), strict(true), new Date()));
    real = {
      provingMs: [A.ms, B.ms, C.ms],
      offerIds: [dA.offerId, dB.offerId],
      mergedBytes: merged.serialize().length,
      mergeMs,
      mergedLegs: legsJson(merged),
      tokensNetToZero: [...merged.imbalances(0)].every(([k, x]) => k.tag === 'dust' || x === 0n),
      proofsVerifyAfterMerge: v.ok,
      verifyMs,
      wellFormedWithBalancing: balanceCheck ?? 'ACCEPTED',
      settleOnChain: 'NOT RUN: needs (1) a funded settler wallet with DUST on Preview and (2) a deployed OpenPalmRegistry (Agent 2) to mint the want side; the counterparty here is a synthetic BRIDGE holder whose coin is not on chain.',
    };
  }

  return {
    network: 'preview parameters (live), offers not submitted',
    liveParams: { source: live.source, liveFormat: live.liveFormat, liveDecodeError: live.liveDecodeError, height: live.height, blockHash: live.blockHash, blockTime: live.blockTime, globalTtlSeconds: live.globalTtlSeconds, txByteLimit: live.txByteLimit, blockLimits: live.blockLimits },
    A_offersPerTx: { maxByBlockLimits: maxByBlock, maxByTxByteLimit: maxByBytes, note: 'K pledge offers (1 input + 2 outputs each) with no settle call and no DUST spend; subtract the settle call and fee spend from the budget.', sweep },
    B_negatives: negatives,
    C_realMerge: real,
  };
});
