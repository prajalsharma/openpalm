// Experiment 7 / the demo, ON CHAIN (Preview, Ledger 9):
//   one shielded 100 tUSD coin pledged to three campaigns (Nepal footbridge, Bhutan shelter, Aceh water),
//   the footbridge settles, the other two pledges become CONSUMED.
//
//   npx tsx scripts/poc/07-demo-same-coin-settle.ts [--phase build|settle|all]
//
// Phases (resumable; public progress in scripts/poc/out/demo-state.json → .demo):
//   build : pick the exactly-100-tUSD coin, build + prove three pledge offers from it (WASM),
//           ingest each through the offer service (same code as POST /v1/offers).
//   settle: run the offer indexer pass (mirror + monitor) so offers go LIVE, then settle the
//           footbridge with Agent 2's executeBatch registered via registerSettlementExecution
//           (same flow as POST /api/campaigns/[id]/settle), then run the indexer pass again and
//           read the final statuses from the offer service + nullifiers from the Midnight indexer.
// Requires scripts/deploy/demo-setup.ts to have run (tUSD, mint, registry, campaigns live).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { buildPledgeOffer } from '../../src/lib/midnight/offers/build';
import { decodeOffer } from '../../src/lib/midnight/offers/codec';
import { openNodeSession } from '../../src/lib/midnight/node/session';
import { shieldedSnapshotOf } from '../../src/lib/midnight/wallet/node';
import {
  NodeCompiledRegistry,
  REGISTRY_PRIVATE_STATE_ID,
  REGISTRY_ZK_DIR,
  createRegistryPrivateState,
} from '../../src/lib/midnight/server/registry-contract';
import { readCampaignTerms, readCampaignChainState } from '../../src/lib/midnight/server/read-registry';
import { fromHex } from '../../src/lib/midnight/encoding';
import { previewConfig, run } from './common';
import { spentNullifiers } from './chain';

const ROOT = process.cwd();
const ENV = path.join(ROOT, '.env.local');
const STATE = path.join(ROOT, 'scripts', 'poc', 'out', 'demo-state.json');
const SLUGS = ['demo-nepal-trishuli-footbridge', 'demo-bhutan-haa-shelter-water', 'demo-aceh-clean-water'] as const;
const GIVE = 100_000_000n; // 100 tUSD (6 decimals)
// The campaign that settles. Default: Bhutan (target 250 tUSD), so a 100 tUSD settlement locks nothing
// and all three demonstration campaigns stay open. Set DEMO_SETTLE_SLUG to choose another.
const SETTLE: (typeof SLUGS)[number] = (SLUGS as readonly string[]).includes(process.env.DEMO_SETTLE_SLUG ?? '') ? (process.env.DEMO_SETTLE_SLUG as (typeof SLUGS)[number]) : SLUGS[1];
const OTHERS = SLUGS.filter((x) => x !== SETTLE);

function loadEnvFile(): void {
  if (!existsSync(ENV)) return;
  for (const line of readFileSync(ENV, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '');
  }
}
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const log = (m: string) => console.error(`[demo ${new Date().toISOString().slice(11, 19)}] ${m}`);

interface DemoState {
  coinNonce?: string;
  offers?: Record<string, { offerId: string; bech32File: string; provingMs: number; sizeBytes: number; nullifier: string; ingest?: unknown }>;
  settle?: unknown;
  final?: unknown;
}

void run('07-demo-same-coin-settle', async () => {
  loadEnvFile();
  process.env.MIDNIGHT_NETWORK = 'preview';
  const phase = arg('phase') ?? 'all';
  const full = JSON.parse(readFileSync(STATE, 'utf8')) as {
    tusd: { address: string; color: string };
    registry: { address: string };
    campaigns: Record<string, { campaignId: string; chainId: string; recorded?: string }>;
    demo?: DemoState;
  };
  const demo: DemoState = (full.demo ??= {});
  const save = () => writeFileSync(STATE, JSON.stringify(full, null, 2) + '\n');
  for (const s of SLUGS) if (!full.campaigns[s]?.recorded) throw new Error(`campaign ${s} is not live yet; run scripts/deploy/demo-setup.ts`);
  const registry = full.registry.address;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { offerService } = await import('../../src/lib/offer-indexer');
  const { ingestOffer } = await import('../../src/lib/offer-indexer/ingest');
  const { getOfferPublisher } = await import('../../src/lib/da');
  const { store, live } = offerService(db as never);
  const c = previewConfig();

  const s = await openNodeSession({ network: 'preview' });
  try {
    // ── build ────────────────────────────────────────────────────────────
    if ((phase === 'build' || phase === 'all') && !demo.offers) {
      const snap = shieldedSnapshotOf(await (await import('rxjs')).firstValueFrom(s.wallet.wallet.state()));
      const coin = snap.coins.find((x) => x.type.toLowerCase() === full.tusd.color.toLowerCase() && x.value === GIVE);
      if (!coin) throw new Error(`no coin of exactly ${GIVE} tUSD in the wallet (coins: ${snap.coins.map((x) => `${x.value}`).join(', ')})`);
      demo.coinNonce = coin.nonce;
      demo.offers = {};
      const pw = { networkId: 'preview' as const, secretKeys: s.wallet.shieldedSecretKeys, snapshot: async () => snap };
      for (const slug of SLUGS) {
        const cc = full.campaigns[slug]!;
        const t = await readCampaignTerms(registry, cc.chainId);
        if (!t.ok) throw new Error(`terms ${slug}: ${t.error.message}`);
        const terms = t.value;
        if ((GIVE * terms.priceDenominator) % terms.priceNumerator !== 0n) throw new Error(`${slug}: 100 tUSD is not a whole number of allocation units`);
        const want = (GIVE * terms.priceDenominator) / terms.priceNumerator;
        log(`${slug}: building pledge 100 tUSD → ${want} units (backing coin ${coin.nonce.slice(0, 12)}…)`);
        const built = await buildPledgeOffer(pw, s.prover, { terms, giveAmount: GIVE, wantAmount: want, backingCoin: coin.nonce, campaignSlug: slug });
        const file = path.join(ROOT, 'scripts', 'poc', 'out', `07-${slug}-${built.decoded.offerId.slice(0, 16)}.txt`);
        writeFileSync(file, built.bech32 + '\n');
        const ing = await ingestOffer(built.bech32, { store, live, publisher: getOfferPublisher() });
        demo.offers[slug] = {
          offerId: built.decoded.offerId,
          bech32File: path.relative(ROOT, file),
          provingMs: built.provingMs,
          sizeBytes: built.decoded.sizeBytes,
          nullifier: built.decoded.inputs[0]!.nullifier,
          ingest: ing,
        };
        save();
        log(`${slug}: offer ${built.decoded.offerId.slice(0, 16)}… proved in ${built.provingMs} ms; service status ${ing.status}`);
      }
    }
    if (phase === 'build') return { demo };

    // ── settle the footbridge ────────────────────────────────────────────
    const { runOfferPass } = await import('../indexer/run');
    if (!demo.settle) {
      log('offer indexer pass (mirror + monitor) before settling…');
      const pass1 = await runOfferPass(db as never, { maxBlocks: 5000, timeoutMs: 120_000 });
      const bridge = full.campaigns[SETTLE]!;
      const offerId = demo.offers![SETTLE]!.offerId;
      const row = await store.getOffer(offerId);
      log(`footbridge offer status after pass: ${row?.status} (${row?.status_reason ?? ''})`);
      if (row?.status !== 'LIVE') throw new Error(`footbridge offer is ${row?.status}; cannot settle (${row?.status_reason})`);

      const { registerSettlementExecution, getSettlementEngine } = await import('../../src/lib/offer-indexer/seams');
      const { persistPlannedBatches, applyEngineResult, batchToApi } = await import('../../src/lib/offer-indexer/settlement');
      const { audit } = await import('../../src/server/campaigns');
      const t = await readCampaignTerms(registry, bridge.chainId);
      if (!t.ok) throw new Error(t.error.message);
      const providers = s.providers(REGISTRY_ZK_DIR);
      const orgSecret = fromHex(process.env.OPENPALM_DEMO_ORGANIZER_SECRET!);
      registerSettlementExecution(async () => ({
        network: 'preview',
        registryAddress: registry,
        fundingColor: t.value.fundingColor,
        allocationColor: t.value.allocation.color,
        offerBytes: new Map([[offerId, (await store.getOfferBytes(offerId))!]]),
        providers: providers as never,
        wallet: { ...providers.walletProvider, ...providers.midnightProvider, supportedEras: providers.walletProvider.supportedEras } as never,
        compiledContract: NodeCompiledRegistry,
        privateStateId: REGISTRY_PRIVATE_STATE_ID,
        privateState: createRegistryPrivateState({ organizerSecretKey: orgSecret }),
        recheckLive: async (ids) => {
          const m = new Map();
          for (const id of ids) {
            const r = await store.getOffer(id);
            m.set(id, { status: r?.status ?? 'RECEIVED', checkedAtBlock: null, checkedAt: new Date().toISOString(), expiresAt: null });
          }
          return m;
        },
      }));
      const engine = await getSettlementEngine();
      if (!engine || engine.canExecute === false) throw new Error('settlement engine not executable');
      const decoded = decodeOffer((await store.getOfferBytes(offerId))!, { network: 'preview' });
      const plan = await engine.planBatches(
        { campaignId: bridge.chainId, requestedBy: 'scripts/poc/07-demo', offerIds: [offerId], maxOffersPerTx: 48 },
        [decoded],
        live,
      );
      log(`planned ${plan.length} batch(es): ${plan.map((b) => `${b.totalFunding}/${b.totalAllocation}`).join(', ')}`);
      const rows = await persistPlannedBatches(store, bridge.campaignId, plan, null as never);
      const results = [];
      for (const b of rows) {
        if (!(await store.updateBatch(b.id, 'PLANNED', { status: 'PROVING' }))) continue;
        const claimed = { ...b, status: 'PROVING' as const };
        const t0 = Date.now();
        const result = await engine.executeBatch({ ...batchToApi(claimed, 'preview', registry), campaignId: bridge.chainId });
        const after = await applyEngineResult(store, claimed, result, registry);
        await audit(db as never, {
          campaignId: bridge.campaignId,
          type: `settlement.${after.status.toLowerCase()}`,
          actorId: null,
          txHash: after.tx_hash,
          metadata: { batch: after.batch_number, offers: after.offer_ids.length, error: after.error ?? undefined, by: 'scripts/poc/07-demo' },
        });
        results.push({ status: result.status, tx: result.tx, error: result.error, ms: Date.now() - t0 });
        log(`batch ${b.batch_number}: ${result.status} ${result.tx?.txHash ?? result.error ?? ''}`);
      }
      // Record the settlement only once it is confirmed, so a failed attempt is retried on the next run.
      if (!results.some((r) => r.status === 'CONFIRMED')) throw new Error(`settlement did not confirm: ${JSON.stringify(results)}`);
      demo.settle = { pass1: { chain: pass1.chain, monitor: pass1.monitor, errors: pass1.errors }, batches: results };
      save();
    }

    // ── observe: indexer pass, statuses, nullifiers, registry state ─────
    log('offer indexer pass after settlement…');
    const pass2 = await runOfferPass(db as never, { maxBlocks: 5000, timeoutMs: 120_000 });
    const head = (await (await fetch(c.indexer, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ block { height } }' }) })).json()) as { data: { block: { height: number } } };
    const statuses: Record<string, unknown> = {};
    for (const slug of SLUGS) {
      const o = demo.offers![slug]!;
      const r = await store.getOffer(o.offerId);
      statuses[slug] = { offerId: o.offerId, status: r?.status, reason: r?.status_reason };
    }
    const nul = demo.offers![SETTLE]!.nullifier;
    const spent = await spentNullifiers(c.indexerWS, [nul], head.data.block.height, 5_000, 5);
    const chainState = await readCampaignChainState(registry, full.campaigns[SETTLE]!.chainId);
    demo.final = {
      pass2: { chain: pass2.chain, monitor: pass2.monitor, settlements: pass2.settlements, errors: pass2.errors },
      statuses,
      sharedNullifier: nul,
      nullifierSpentOnChain: spent[0] ?? null,
      footbridgeChainState: chainState.ok ? chainState.value : chainState.error,
    };
    save();
    const st = statuses as Record<string, { status?: string }>;
    return {
      ok: st[SETTLE]?.status === 'SETTLED' && OTHERS.every((o) => st[o]?.status === 'CONSUMED'),
      network: 'preview',
      demo,
    };
  } finally {
    await s.stop();
  }
});
