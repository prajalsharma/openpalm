// OpenPalm indexer job.
//
//   npx tsx --env-file=.env.local scripts/indexer/run.ts            # one pass
//   npx tsx --env-file=.env.local scripts/indexer/run.ts --watch 30 # every 30 s
//
// For every live (or suspended-but-deployed) campaign: read contract actions
// from the Midnight indexer (subscription from the stored block cursor up to the
// latest action), upsert them into `transactions` as finalized/failed with
// source='indexer', insert `audit_events` idempotently, then re-check
// client-reported pending rows. Needs NEXT_PUBLIC_SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY and the network/indexer env
// (NEXT_PUBLIC_MIDNIGHT_NETWORK, BLOCKFROST_PROJECT_ID for preprod, or
// MIDNIGHT_INDEXER_URL + MIDNIGHT_INDEXER_WS_URL).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createLiveness, syncChain, type ChainSyncResult } from '../../src/lib/offer-indexer/liveness';
import { auditWriter, runMonitorPass, type MonitorResult } from '../../src/lib/offer-indexer/monitor';
import { reconcileSettlements, type ReconcileSettlementsResult } from '../../src/lib/offer-indexer/settlement';
import { OfferStore } from '../../src/lib/offer-indexer/store';
import { getIndexerEndpoints } from '../../src/server/indexer/config';
import { reconcilePending, syncCampaign, type SyncCampaignResult } from '../../src/server/indexer/sync';

export { lookupTransaction, txMatches } from '../../src/server/indexer/client';
export { syncCampaign, reconcilePending, writeChainFacts } from '../../src/server/indexer/sync';

function serviceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for the indexer job.');
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export interface OfferPassResult {
  chain: ChainSyncResult | null;
  settlements: ReconcileSettlementsResult | null;
  monitor: MonitorResult | null;
  errors: string[];
}

/**
 * OpenPalm 2.0 offer pass. Order matters:
 *   1. mirror chain blocks → spent_nullifiers / known_roots (evidence first);
 *   2. reconcile SUBMITTED settlement batches (indexer-confirmed tx → SETTLED),
 *      BEFORE the monitor, so an offer spent by its own settlement is never
 *      marked CONSUMED;
 *   3. monitor every open offer (spent nullifier → CONSUMED for every other
 *      offer on that coin, root aged → EXPIRED, roots known → LIVE).
 * Each step is idempotent; a crash anywhere is repaired by the next pass.
 */
export async function runOfferPass(admin: SupabaseClient, opts: { maxBlocks?: number; timeoutMs?: number } = {}): Promise<OfferPassResult> {
  const store = new OfferStore(admin);
  const live = createLiveness(store);
  const out: OfferPassResult = { chain: null, settlements: null, monitor: null, errors: [] };
  try {
    out.chain = await syncChain(store, { maxBlocks: opts.maxBlocks, timeoutMs: opts.timeoutMs });
    if (out.chain.error) out.errors.push(`chain: ${out.chain.error}`);
  } catch (e) {
    out.errors.push(`chain: ${e instanceof Error ? e.message : 'failed'}`);
  }
  try {
    out.settlements = await reconcileSettlements(store);
  } catch (e) {
    out.errors.push(`settlements: ${e instanceof Error ? e.message : 'failed'}`);
  }
  try {
    out.monitor = await runMonitorPass(store, live, { audit: auditWriter(admin) });
  } catch (e) {
    out.errors.push(`monitor: ${e instanceof Error ? e.message : 'failed'}`);
  }
  return out;
}

export async function runOnce(admin: SupabaseClient): Promise<{ campaigns: SyncCampaignResult[]; pending: Awaited<ReturnType<typeof reconcilePending>> | null }> {
  const endpoints = getIndexerEndpoints();
  if (!endpoints) throw new Error('Indexer endpoint not configured (preprod needs BLOCKFROST_PROJECT_ID).');
  const { data, error } = await admin
    .from('campaigns')
    .select('id,contract_address')
    .in('app_status', ['live', 'suspended'])
    .not('contract_address', 'is', null);
  if (error) throw new Error(`campaign list failed: ${error.code ?? ''}`);
  const results: SyncCampaignResult[] = [];
  for (const c of (data ?? []) as { id: string; contract_address: string }[]) {
    try {
      results.push(await syncCampaign(admin, c, { endpoints }));
    } catch (e) {
      results.push({ campaignId: c.id, facts: 0, complete: false, lastBlockHeight: null, error: e instanceof Error ? e.message : 'failed' });
    }
  }
  let pending = null;
  try {
    pending = await reconcilePending(admin, { endpoints });
  } catch (e) {
    console.error('[indexer] pending reconcile failed:', e instanceof Error ? e.message : e);
  }
  return { campaigns: results, pending };
}

async function main() {
  const args = process.argv.slice(2);
  const watchIdx = args.indexOf('--watch');
  const intervalSec = watchIdx >= 0 ? Math.max(5, Number(args[watchIdx + 1] ?? 30) || 30) : 0;
  const admin = serviceClient();
  const endpoints = getIndexerEndpoints();
  // Log the network only: endpoint URLs can carry the Blockfrost project id.
  console.log(`[indexer] network=${endpoints?.network ?? 'unconfigured'} mode=${intervalSec ? `watch ${intervalSec}s` : 'once'}`);
  do {
    const started = Date.now();
    try {
      const r = await runOnce(admin);
      for (const c of r.campaigns) {
        console.log(
          `[indexer] campaign=${c.campaignId} facts=${c.facts} complete=${c.complete} height=${c.lastBlockHeight ?? '-'}${c.error ? ` error="${c.error}"` : ''}`,
        );
      }
      if (r.pending) console.log(`[indexer] pending checked=${r.pending.checked} finalized=${r.pending.finalized} removed=${r.pending.removed}`);
      const o = await runOfferPass(admin);
      if (o.chain) console.log(`[offers] chain ${o.chain.fromHeight}→${o.chain.toHeight} blocks=${o.chain.blocks} spent=${o.chain.spentNullifiers} roots=${o.chain.roots} complete=${o.chain.complete}`);
      if (o.settlements) console.log(`[offers] settlements checked=${o.settlements.checked} confirmed=${o.settlements.confirmed} failed=${o.settlements.failed}`);
      if (o.monitor) console.log(`[offers] monitor checked=${o.monitor.checked} changed=${o.monitor.changed} errors=${o.monitor.errors} ${JSON.stringify(o.monitor.byStatus)}`);
      for (const err of o.errors) console.error(`[offers] ${err}`);
      console.log(`[indexer] pass done in ${Date.now() - started} ms (${r.campaigns.length} campaigns)`);
    } catch (e) {
      console.error('[indexer] pass failed:', e instanceof Error ? e.message : e);
      if (!intervalSec) process.exitCode = 1;
    }
    if (intervalSec) await new Promise((res) => setTimeout(res, intervalSec * 1000));
  } while (intervalSec);
}

const invokedDirectly = process.argv[1] && /scripts[\\/]indexer[\\/]run\.ts$/.test(process.argv[1]);
if (invokedDirectly) {
  void main();
}
