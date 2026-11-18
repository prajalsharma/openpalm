// Experiment 5: offer expiry and liveness, measured (never hardcoded).
//   npx tsx scripts/poc/05-liveness-ttl.ts
// a. global_ttl from Preview's live ledger parameters
// b. root retention of the ledger's own ZswapChainState (offline, binary search)
// c. root recency on Preview: when did the tip's Zswap root first appear → expiresAt
// d. CONSUMED detection: nullifier lookup on Preview (a real spent nullifier, and our offer's)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LedgerParameters, ZswapChainState, ZswapLocalState, ZswapOffer, ZswapOutput, ZswapSecretKeys, createShieldedCoinInfo, sampleRawTokenType } from '@midnightntwrk/ledger-v9';
import { decodeOffer } from '../../src/lib/midnight/offers/codec';
import { previewConfig, run } from './common';
import { gql, ledger8PreviewSnapshot } from './preview-params';
import { blockRoots, spentNullifiers, tip } from './chain';

const ttlOf = (p: LedgerParameters) => Number(/global_ttl:\s*Duration\(\s*(\d+)/.exec(p.toString())?.[1] ?? NaN);

function standaloneRetention(retention: bigint): { acceptedAt: number; rejectedAt: number } {
  const sk = ZswapSecretKeys.fromSeed(new Uint8Array(32).fill(9));
  const T = sampleRawTokenType(), B = sampleRawTokenType();
  const coin = createShieldedCoinInfo(T, 100n);
  const t0 = new Date('2026-11-17T00:00:00Z');
  const ls = new ZswapLocalState().insertCoin(sk, coin);
  const q = [...ls.coins][0]!;
  const offer = () => { const [, i] = ls.spend(sk, q, 0); return ZswapOffer.fromInput(i).merge(ZswapOffer.fromOutput(ZswapOutput.new(createShieldedCoinInfo(B, 1n), 0, sk.coinPublicKey, sk.encryptionPublicKey))); };
  const ok = (dt: number) => {
    let c = new ZswapChainState().tryApply(ZswapOffer.fromOutput(ZswapOutput.new(coin, 0, sk.coinPublicKey, sk.encryptionPublicKey)))[0].postBlockUpdate(t0, retention);
    c = c.tryApply(ZswapOffer.fromOutput(ZswapOutput.new(createShieldedCoinInfo(T, 1n), 0, sk.coinPublicKey, sk.encryptionPublicKey)))[0].postBlockUpdate(new Date(t0.getTime() + dt * 1000), retention);
    try { c.tryApply(offer()); return true; } catch { return false; }
  };
  let lo = 1, hi = 30 * 86400;
  while (hi - lo > 1) { const m = Math.floor((lo + hi) / 2); if (ok(m)) lo = m; else hi = m; }
  return { acceptedAt: lo, rejectedAt: hi };
}

void run('05-liveness-ttl', async () => {
  const c = previewConfig();
  // a. params
  const d = await gql<{ block: { height: number; ledgerParameters: string } }>(c.indexer, '{ block { height ledgerParameters } }');
  const blob = Buffer.from(d.block.ledgerParameters, 'hex');
  const format = blob.subarray(0, 40).toString('latin1').split(':').slice(0, 2).join(':');
  let liveTtl: number | null = null;
  let liveDecode = 'ok';
  try { liveTtl = ttlOf(LedgerParameters.deserialize(blob)); } catch (e) { liveDecode = (e instanceof Error ? e.message : String(e)).slice(0, 160); }
  // byte read: the v5 snapshot's global_ttl u64 sits at a fixed distance from the end; read the same slot in the live blob
  const snapHex = readFileSync(path.join(process.cwd(), 'scripts', 'poc', 'preview-ledger8-params.hex'), 'utf8').trim();
  const snap = Buffer.from(snapHex, 'hex');
  const snapTtl = ttlOf(ledger8PreviewSnapshot());
  const le = Buffer.alloc(8); le.writeBigUInt64LE(BigInt(snapTtl));
  const slot = snap.indexOf(le);
  if (slot < 0) throw new Error('global_ttl not found in the Ledger-8 snapshot');
  // anchor: the bytes that FOLLOW global_ttl in the decoded v5 layout
  const anchor = snap.subarray(slot + 8);
  const at = blob.indexOf(anchor);
  const byteReadTtl = at >= 8 ? Number(blob.readBigUInt64LE(at - 8)) : NaN;
  const trailingNewBytes = at >= 0 ? blob.length - (at + anchor.length) : null;
  const ttlSeconds = liveTtl ?? byteReadTtl;
  if (!Number.isFinite(ttlSeconds)) throw new Error('could not read global_ttl');

  // b. offline retention
  const retention = standaloneRetention(BigInt(ttlSeconds));
  const initialTtl = ttlOf(LedgerParameters.initialParameters());

  // c. root recency at the tip
  const t = await tip(c.indexer);
  const window = Number(process.env.ROOT_SCAN ?? 300);
  const blocks = await blockRoots(c.indexer, Math.max(1, t.height - window), t.height);
  const sameRoot = blocks.filter((b) => b.root === t.zswapMerkleTreeRoot).sort((a, b) => a.height - b.height);
  const firstSeen = sameRoot[0]!;
  const scanReachedStart = firstSeen.height === blocks[0]!.height;
  const distinctRoots = new Set(blocks.map((b) => b.root)).size;
  const expiresAt = new Date(firstSeen.timestamp + ttlSeconds * 1000).toISOString();

  // our offer's root/nullifier (synthetic coin)
  const fixture = new Uint8Array(readFileSync(path.join(process.cwd(), 'tests', 'offers', 'fixtures', 'wasm-proven-offer.bin')));
  const off = decodeOffer(fixture, { network: 'preview' });
  const ourRoot = off.inputs[0]!.root!;
  const ourRootOnChain = blocks.some((b) => b.root === ourRoot);

  // d. liveness by nullifier
  const sample = await spentNullifiers(c.indexerWS, ['ab'], t.height, 6_000, 3);
  const real = sample[0];
  const realExact = real ? await spentNullifiers(c.indexerWS, [real.nullifier], t.height, 4_000, 5) : [];
  const t0 = Date.now();
  const ours = await spentNullifiers(c.indexerWS, [off.inputs[0]!.nullifier], t.height, 4_000, 5);
  const lookupMs = Date.now() - t0;

  return {
    network: 'preview (live, read-only)',
    a_globalTtl: {
      liveParamsFormat: format,
      liveDecode,
      byteReadSeconds: byteReadTtl,
      byteReadMethod: `u64 LE immediately before the ${anchor.length}-byte sequence that follows global_ttl in the decoded Ledger-8 (v5) blob; found in the live blob: ${at >= 0}; live blob has ${trailingNewBytes} extra trailing bytes (new Ledger-9 fields)`,
      ledger8SnapshotSeconds: snapTtl,
      usedSeconds: ttlSeconds,
      usedDays: ttlSeconds / 86400,
    },
    b_standaloneZswapChainState: { ...retention, initialParametersGlobalTtl: initialTtl, retentionPassed: ttlSeconds, note: 'Ledger 9: ZswapChainState.postBlockUpdate(tblock, retentionDuration) takes the retention explicitly; the node passes global_ttl. Boundary must equal the value passed.' },
    c_rootRecency: {
      tipHeight: t.height,
      tipTime: new Date(t.timestamp).toISOString(),
      tipRoot: t.zswapMerkleTreeRoot,
      rootFormat: `${t.zswapMerkleTreeRoot.length / 2} bytes, prefix ${t.zswapMerkleTreeRoot.slice(0, 2)} (codec extractInputRoot yields the same shape: ${ourRoot.length / 2} bytes, prefix ${ourRoot.slice(0, 2)})`,
      scannedBlocks: blocks.length,
      distinctRootsInScan: distinctRoots,
      tipRootFirstSeen: { height: firstSeen.height, time: new Date(firstSeen.timestamp).toISOString(), lowerBoundOnly: scanReachedStart },
      expiresAtForAnOfferCitingTipRoot: expiresAt,
      rule: 'expiresAt = time the cited root was first a chain root + global_ttl (an offer proven later cites a newer root; re-prove refreshes)',
      ourSyntheticOfferRootOnChain: ourRootOnChain,
      ourSyntheticOfferStatus: ourRootOnChain ? 'LIVE' : 'INVALID (ROOT_UNKNOWN: synthetic coin)',
    },
    d_consumedDetection: {
      method: 'indexer subscription shieldedNullifierTransactions(nullifierPrefixes, fromBlock:0, toBlock:tip)',
      realSpentSample: real ?? null,
      realExactLookup: realExact.length ? { status: 'CONSUMED', spendingTxHash: realExact[0]!.transactionHash, blockHeight: realExact[0]!.blockHeight } : 'not found',
      ourOfferNullifier: off.inputs[0]!.nullifier,
      ourOfferLookup: ours.length ? { status: 'CONSUMED', spendingTxHash: ours[0]!.transactionHash } : 'not spent',
      lookupMs,
      ownSpendThenConsumed: 'NOT RUN: needs a funded wallet whose coin backs an offer; blocked by Preview Ledger-9 upgrade (wallet-sdk 1.2.0 cannot sync) + no tNIGHT/tUSD.',
    },
  };
});
