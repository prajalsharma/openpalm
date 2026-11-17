// Experiment 3b (lead question): can a BOUND offer (Lace/makeIntent-shaped,
// markers signature/proof/binding) be merged into an UNBOUND proven transaction
// (what proveTx yields and what the settle call is before balancing)?
//   npx tsx scripts/poc/03b-bound-vs-unbound.ts
// Inputs: two REAL WASM-proven offers on different coins: experiment 1's fixture
// and experiment 2's bridge offer (scripts/poc/out/02-bridge-*.bin).
// A bound offer is produced from a real unbound one with Transaction.bind().
// We cannot call Lace's makeIntent here (no browser wallet), so what the wallet
// returns for payFees:false is NOT measured; this answers the ledger question.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { LedgerState, WellFormedStrictness, type Transaction, type Signaturish, type Proofish, type Bindingish } from '@midnight-ntwrk/ledger-v8';
import { decodeOffer, parseOfferHeader, verifyOfferProofs } from '../../src/lib/midnight/offers/codec';
import { OUT_DIR, run } from './common';

type AnyTx = Transaction<Signaturish, Proofish, Bindingish>;
const strict = () => {
  const s = new WellFormedStrictness();
  s.enforceBalancing = false;
  s.verifyNativeProofs = true;
  s.verifyContractProofs = true;
  s.verifySignatures = true;
  s.enforceLimits = false;
  return s;
};
const attempt = (label: string, f: () => AnyTx) => {
  try {
    const m = f();
    const bytes = m.serialize();
    const stage = parseOfferHeader(bytes).stage;
    let wf: string = 'ACCEPTED';
    try { m.wellFormed(LedgerState.blank('preview'), strict(), new Date()); } catch (e) { wf = (e instanceof Error ? e.message : String(e)).slice(0, 200); }
    let bindAfter: string = 'n/a';
    if (stage === 'proven-unbound') {
      try { (m as Transaction<Signaturish, Proofish, Bindingish>).bind(); bindAfter = 'bind() ok'; } catch (e) { bindAfter = (e instanceof Error ? e.message : String(e)).slice(0, 160); }
    }
    return { label, merged: true, resultStage: stage, bytes: bytes.length, wellFormedNoBalancing: wf, bindAfterMerge: bindAfter };
  } catch (e) {
    return { label, merged: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 240) };
  }
};

void run('03b-bound-vs-unbound', async () => {
  const fx = new Uint8Array(readFileSync(path.join(process.cwd(), 'tests', 'offers', 'fixtures', 'wasm-proven-offer.bin')));
  const f2 = readdirSync(OUT_DIR).find((f) => /^02-bridge-.*\.bin$/.test(f));
  if (!f2) throw new Error('run 02-same-coin-three-offers.ts first (needs a second real offer)');
  const b2 = new Uint8Array(readFileSync(path.join(OUT_DIR, f2)));
  const U1 = decodeOffer(fx, { network: 'preview' }).tx;
  const U2 = decodeOffer(b2, { network: 'preview' }).tx;
  const B1 = U1.bind() as unknown as AnyTx;
  const B2 = U2.bind() as unknown as AnyTx;
  const boundBytes = B1.serialize();
  const boundDecoded = decodeOffer(boundBytes, { network: 'preview' });
  const results = [
    attempt('unbound ⊕ unbound (baseline: what executeBatch does)', () => U1.merge(U2)),
    attempt('unbound ⊕ bound', () => U1.merge(B2 as never)),
    attempt('bound ⊕ unbound', () => B1.merge(U2 as never)),
    attempt('bound ⊕ bound', () => B1.merge(B2)),
  ];
  const ub = results[1]!;
  const answer = ub.merged
    ? `The ledger MERGES a bound offer into an unbound transaction (result stage ${(ub as { resultStage?: string }).resultStage}; wellFormed without balancing: ${(ub as { wellFormedNoBalancing?: string }).wellFormedNoBalancing}).`
    : `The ledger REFUSES to merge a bound offer into an unbound transaction: ${(ub as { error?: string }).error}`;
  return {
    network: 'preview id embedded; offline, real proofs',
    inputs: { unbound1: decodeOffer(fx).offerId, unbound2: decodeOffer(b2).offerId },
    boundOffer: { stage: boundDecoded.header.stage, bytes: boundBytes.length, offerIdChangesWhenBound: boundDecoded.offerId !== decodeOffer(fx).offerId, proofsVerify: verifyOfferProofs(boundDecoded.tx, 'preview').ok },
    results,
    answer,
    notMeasured: 'What Lace makeIntent(..., {payFees:false}) actually returns (bound or unbound) needs a browser + Lace on a network our stack can sync; not run.',
  };
});
