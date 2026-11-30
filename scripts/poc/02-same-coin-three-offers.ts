// Experiment 2: one coin offered to three campaigns (bridge / clinic / school).
//   npx tsx scripts/poc/02-same-coin-three-offers.ts
// Part 1 (executed, real WASM proofs): three proven offers A/B/C from ONE backing
//   coin, each wanting a different campaign's allocation colour. Assert: same
//   input nullifier, all decode two-sided, three distinct offer ids.
// Part 2 (executed, ledger-level, offline): a ZswapChainState that contains the
//   backing coin applies offer B (the "settled" campaign); applying A or C
//   afterwards is rejected by the ledger with a double-spend on the shared
//   nullifier, i.e. they are CONSUMED. Proof verification is not part of
//   tryApply; proofs are checked separately with verifyOfferProofs.
// Part 3 (on chain): NOT RUN unless a funded Preview wallet + deployed registry
//   exist; see the blocker printed in the result.
import { ZswapChainState, ZswapOutput, ZswapOffer, sampleRawTokenType } from '@midnightntwrk/ledger-v9';
import { decodeOffer, inputNullifiers, verifyOfferProofs } from '../../src/lib/midnight/offers/codec';
import { assemblePledgeOffer } from '../../src/lib/midnight/offers/build';
import { makeProver } from '../../src/lib/midnight/offers/prover';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { OUT_DIR, run } from './common';
import { syntheticWallet } from './offline';

void run('02-same-coin-three-offers', async () => {
  const w = syntheticWallet([100_000_000n], 'giver-three-campaigns');
  const coin = w.coins[0]!;
  const campaigns = { bridge: sampleRawTokenType(), clinic: sampleRawTokenType(), school: sampleRawTokenType() };
  const prover = await makeProver();
  const built: Record<string, ReturnType<typeof decodeOffer> & { provingMs: number }> = {};
  for (const [name, color] of Object.entries(campaigns)) {
    const unproven = assemblePledgeOffer({ networkId: 'preview', secretKeys: w.sk, localState: w.ls, coin, giveColor: w.color, giveAmount: 100_000_000n, wantColor: color, wantAmount: 100n });
    const p = await prover.proveTimed(unproven);
    built[name] = Object.assign(decodeOffer(p.tx.serialize(), { network: 'preview' }), { provingMs: p.ms });
    writeFileSync(path.join(OUT_DIR, `02-${name}-${built[name]!.offerId.slice(0, 16)}.bin`), built[name]!.rawBytes);
  }
  const [A, B, C] = [built.bridge!, built.clinic!, built.school!];
  const nulls = [A, B, C].map((d) => d.inputs[0]!.nullifier);
  const part1 = {
    offerIds: { bridge: A.offerId, clinic: B.offerId, school: C.offerId },
    provingMs: [A.provingMs, B.provingMs, C.provingMs],
    sizeBytes: [A.sizeBytes, B.sizeBytes, C.sizeBytes],
    sharedNullifier: nulls[0],
    assertSameNullifier: new Set(nulls).size === 1 && inputNullifiers(A.tx)[0] === nulls[0],
    assertDistinctIds: new Set([A.offerId, B.offerId, C.offerId]).size === 3,
    assertAllTwoSided: [A, B, C].every((d) => d.gives.length === 1 && d.wants.length === 1),
    assertWantsDiffer: new Set([A, B, C].map((d) => d.wants[0]!.token)).size === 3,
    proofsVerify: [A, B, C].map((d) => verifyOfferProofs(d.tx, 'preview').ok),
  };

  // Part 2: the chain creates the coin (same commitment at index 0 as the local state)
  let chain = new ZswapChainState();
  const coinOut = ZswapOutput.new({ type: coin.type, nonce: coin.nonce, value: coin.value }, 0, w.sk.coinPublicKey, w.sk.encryptionPublicKey);
  chain = chain.tryApply(ZswapOffer.fromOutput(coinOut))[0].postBlockUpdate(new Date(Date.now() - 60_000), 1_209_600n); // Preview global_ttl (14 d)
  const tryApply = (c: ZswapChainState, d: typeof A) => {
    try {
      return { ok: true as const, state: c.tryApply(d.tx.guaranteedOffer!)[0] };
    } catch (e) {
      return { ok: false as const, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) };
    }
  };
  const settleB = tryApply(chain, B);
  if (!settleB.ok) throw new Error(`ledger refused offer B on a state containing its coin: ${settleB.error}`);
  const afterA = tryApply(settleB.state, A);
  const afterC = tryApply(settleB.state, C);
  const beforeA = tryApply(chain, A); // A alone would have been valid
  const part2 = {
    method: 'ZswapChainState.tryApply (ledger-v8 8.1.2), offline',
    offerB_settles: settleB.ok,
    offerA_validBeforeB: beforeA.ok,
    offerA_afterB: afterA.ok ? 'ACCEPTED (unexpected)' : afterA.error,
    offerC_afterB: afterC.ok ? 'ACCEPTED (unexpected)' : afterC.error,
    statusAfterB: { bridge: afterA.ok ? 'LIVE' : 'CONSUMED', clinic: 'SETTLED (ledger-level)', school: afterC.ok ? 'LIVE' : 'CONSUMED' },
  };
  const ok =
    part1.assertSameNullifier && part1.assertDistinctIds && part1.assertAllTwoSided && part1.assertWantsDiffer &&
    part1.proofsVerify.every(Boolean) && part2.offerB_settles && part2.offerA_validBeforeB && !afterA.ok && !afterC.ok;
  return {
    ok,
    network: 'preview network id embedded; offline (not submitted)',
    coinSource: 'synthetic (local + standalone chain state)',
    prover: prover.kind,
    part1,
    part2,
    part3_onChain:
      'NOT RUN. Blockers: (1) Preview upgraded to Ledger 9 (node ledgerVersion 1.0.1, protocolVersion 2001100, event[v14] / ledger-parameters[v8]); our pinned ledger-v8 8.1.2 + wallet-sdk 1.2.0 cannot sync it (Wallet.Sync ParseError). (2) Wallet unfunded (faucet is captcha-gated). (3) OPENPALM_REGISTRY_ADDRESS blank (registry not deployed).',
  };
});
