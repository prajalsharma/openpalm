// Experiment 1: build → prove → encode → decode one pledge offer.
//   npx tsx scripts/poc/01-build-offer.ts            synthetic coin (offline), real WASM proof
//   npx tsx scripts/poc/01-build-offer.ts --wallet   real tUSD coin from the Preview wallet (needs funding)
// Writes the proven bytes to scripts/poc/out/ and the codec test fixture.
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodeOffer, decodedOfferToJson, encodeOffer, isProvenShielded, offerIdOf, toDecodedOffer, verifyOfferProofs } from '../../src/lib/midnight/offers/codec';
import { assemblePledgeOffer } from '../../src/lib/midnight/offers/build';
import { makeProver } from '../../src/lib/midnight/offers/prover';
import { OUT_DIR, run } from './common';
import { campaignColors, syntheticWallet } from './offline';

void run('01-build-offer', async () => {
  if (process.argv.includes('--wallet')) throw new Error('NOT RUN: --wallet mode needs a funded Preview wallet with tUSD (see 00-wallet).');
  const w = syntheticWallet([250_000_000n]);
  const { bridge } = campaignColors();
  const give = 100_000_000n; // 100 tUSD (6 decimals)
  const want = 100n;
  const t0 = Date.now();
  const unproven = assemblePledgeOffer({ networkId: 'preview', secretKeys: w.sk, localState: w.ls, coin: w.coins[0]!, giveColor: w.color, giveAmount: give, wantColor: bridge, wantAmount: want });
  const buildMs = Date.now() - t0;
  const prover = await makeProver();
  const cold = await prover.proveTimed(unproven);
  const warm = await prover.proveTimed(unproven); // same unproven tx again: key/SRS caches now warm
  const bytes = cold.tx.serialize();
  const bech32 = encodeOffer(bytes);
  const t1 = Date.now();
  const d = decodeOffer(bech32, { network: 'preview' });
  const decodeMs = Date.now() - t1;
  const d2 = decodeOffer(d.bech32, { network: 'preview' });
  const t2 = Date.now();
  const v = verifyOfferProofs(d.tx, 'preview');
  const verifyMs = Date.now() - t2;
  const asserts = {
    provenStage: d.header.stage === 'proven-unbound' && isProvenShielded(bytes),
    oneInput: d.inputs.length === 1,
    giveLeg: d.gives.length === 1 && d.gives[0]!.token === w.color && d.gives[0]!.amount === give,
    wantLeg: d.wants.length === 1 && d.wants[0]!.token === bridge && d.wants[0]!.amount === want,
    twoOutputs: d.outputCommitments.length === 2,
    offerIdIsSha256OfBytes: d.offerId === offerIdOf(bytes),
    offerIdStableAcrossReencode: d2.offerId === d.offerId && d2.bech32 === d.bech32,
    proofsVerify: v.ok,
  };
  const file = path.join(OUT_DIR, `01-offer-${d.offerId.slice(0, 16)}.bin`);
  writeFileSync(file, bytes);
  copyFileSync(file, path.join(process.cwd(), 'tests', 'offers', 'fixtures', 'wasm-proven-offer.bin'));
  writeFileSync(path.join(OUT_DIR, `01-offer-${d.offerId.slice(0, 16)}.txt`), bech32 + '\n');
  return {
    ok: Object.values(asserts).every(Boolean),
    network: 'preview (network id embedded; not submitted)',
    coinSource: 'synthetic (local Zswap state; root is not a chain root)',
    prover: prover.kind,
    timingsMs: { build: buildMs, proveCold: cold.ms, proveWarm: warm.ms, decode: decodeMs, verifyProofs: verifyMs },
    sizes: { unprovenBytes: unproven.serialize().length, provenBytes: bytes.length, bech32Chars: bech32.length },
    decoded: decodedOfferToJson(toDecodedOffer(d)),
    asserts,
    verifyError: v.ok ? undefined : v.reason,
    files: [path.relative(process.cwd(), file), 'tests/offers/fixtures/wasm-proven-offer.bin'],
  };
});
