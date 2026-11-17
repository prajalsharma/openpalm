// Settlement persistence + reconciliation around Agent 2's engine.
//
// Invariants:
//   * A batch is CONFIRMED, and its offers SETTLED, ONLY when the Midnight
//     indexer shows the batch tx as SUCCESS and calling the registry's
//     `settle` entry point. The engine's own claim is not enough.
//   * An offer settles at most once (settlements.offer_id unique; offers
//     transition SETTLEMENT_PENDING → SETTLED by compare-and-set).
//   * Planning is idempotent per campaign: while a batch is open
//     (PLANNED/PROVING/SUBMITTED) a second request returns the open batches.
import type { Hex } from '@/lib/chain/types';
import type { SettlementBatch, SettlementBatchStatus } from '@/types/offers';
import { lookupTransaction, type IndexedTransaction, type IndexerResult } from '@/server/indexer/client';
import type { SettlementBatchRow, OfferStore } from './store';

export const OPEN_BATCH_STATUSES: readonly SettlementBatchStatus[] = ['PLANNED', 'PROVING', 'SUBMITTED'];
export const SETTLE_ENTRY_POINT = 'settle';

export type TxLookup = (hash: string) => Promise<IndexerResult<IndexedTransaction | null>>;

const defaultLookup: TxLookup = (h) => lookupTransaction(h, { timeoutMs: 8000 });

/** entryPoint arrives as a name or hex-encoded UTF-8. */
export function entryPointName(raw: string | null): string | null {
  if (!raw) return null;
  const hex = raw.replace(/^0x/, '');
  if (hex.length % 2 === 0 && /^[0-9a-f]+$/i.test(hex)) {
    const text = Buffer.from(hex, 'hex').toString('utf8');
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(text)) return text;
  }
  return raw;
}

/** Does this indexed tx successfully call `entryPoint` on `registryAddress`? */
export function txCallsRegistry(tx: IndexedTransaction, registryAddress: Hex, entryPoint: string): boolean {
  if (tx.resultStatus !== 'SUCCESS') return false;
  const addr = registryAddress.toLowerCase();
  return tx.actions.some((a) => a.kind === 'call' && a.address === addr && entryPointName(a.entryPoint) === entryPoint);
}

export function batchToApi(b: SettlementBatchRow, network: string, registryAddress: Hex | null): SettlementBatch & { blockHeight: number | null } {
  return {
    id: b.id,
    campaignId: b.campaign_id,
    batchNumber: b.batch_number,
    offerIds: b.offer_ids,
    totalFunding: BigInt(b.total_funding),
    totalAllocation: BigInt(b.total_allocation),
    status: b.status,
    tx:
      b.tx_hash && b.status === 'CONFIRMED'
        ? {
            txId: b.tx_hash,
            txHash: b.tx_hash,
            blockHeight: b.block_height === null ? null : Number(b.block_height),
            circuit: 'settle',
            contractAddress: registryAddress ?? '',
            network: (network === 'preview' || network === 'preprod' ? network : 'undeployed') as 'undeployed',
            finalizedAt: b.updated_at,
          }
        : null,
    error: b.error ?? undefined,
    createdAt: b.created_at,
    blockHeight: b.block_height === null ? null : Number(b.block_height),
  };
}

/** Persist planned batches with fresh sequential numbers and move their offers to SETTLEMENT_PENDING. */
export async function persistPlannedBatches(
  store: OfferStore,
  campaignId: string,
  planned: SettlementBatch[],
  requestedBy: string,
): Promise<SettlementBatchRow[]> {
  const existing = await store.batchesFor(campaignId);
  let next = existing.reduce((m, b) => Math.max(m, b.batch_number), 0) + 1;
  const already = new Set<Hex>(existing.filter((b) => b.status !== 'FAILED' && b.status !== 'ABANDONED').flatMap((b) => b.offer_ids));
  const out: SettlementBatchRow[] = [];
  for (const p of planned) {
    // Never put an offer into two live batches (the engine re-validates too).
    const ids = [...new Set(p.offerIds)].filter((id) => !already.has(id));
    if (ids.length === 0) continue;
    const offers = await store.offersByIds(ids);
    const liveIds = offers.filter((o) => o.status === 'LIVE' && o.campaign_id === campaignId).map((o) => o.offer_id);
    if (liveIds.length !== ids.length) continue; // engine plan is stale: skip, caller can re-plan
    const row = await store.insertBatch({
      campaign_id: campaignId,
      batch_number: next++,
      offer_ids: ids,
      total_funding: p.totalFunding.toString(),
      total_allocation: p.totalAllocation.toString(),
      status: 'PLANNED',
      tx_hash: null,
      block_height: null,
      error: null,
      requested_by: requestedBy,
    });
    for (const id of ids) {
      await store.transition(id, 'LIVE', 'SETTLEMENT_PENDING', { status_reason: `in_batch:${row.batch_number}`, settlement_batch_id: row.id });
      already.add(id);
    }
    out.push(row);
  }
  return out;
}

/**
 * Record what the engine reported for a batch. A claimed confirmation is
 * re-checked on the indexer; until the indexer shows it, the batch is only
 * SUBMITTED (reconcileSettlements finishes it).
 */
export async function applyEngineResult(
  store: OfferStore,
  row: SettlementBatchRow,
  result: SettlementBatch,
  registryAddress: Hex,
  lookup: TxLookup = defaultLookup,
): Promise<SettlementBatchRow> {
  const txHash = result.tx?.txHash?.toLowerCase() ?? null;
  if (result.status === 'FAILED' || result.status === 'ABANDONED' || !txHash) {
    const status: SettlementBatchStatus = result.status === 'ABANDONED' ? 'ABANDONED' : 'FAILED';
    await store.updateBatch(row.id, OPEN_BATCH_STATUSES, { status, error: (result.error ?? 'engine returned no transaction').slice(0, 1000) });
    await releaseOffers(store, row);
    return (await store.getBatch(row.id)) ?? row;
  }
  await store.updateBatch(row.id, ['PLANNED', 'PROVING'], { status: 'SUBMITTED', tx_hash: txHash });
  const fresh = (await store.getBatch(row.id)) ?? { ...row, status: 'SUBMITTED' as const, tx_hash: txHash };
  await confirmIfOnChain(store, fresh, registryAddress, lookup);
  return (await store.getBatch(row.id)) ?? fresh;
}

async function releaseOffers(store: OfferStore, row: SettlementBatchRow): Promise<void> {
  for (const id of row.offer_ids) {
    await store.transition(id, 'SETTLEMENT_PENDING', 'LIVE', { status_reason: `batch_${row.batch_number}_failed`, settlement_batch_id: null });
  }
}

/** Check one SUBMITTED batch on the indexer. Returns the new status, or null if unchanged. */
export async function confirmIfOnChain(
  store: OfferStore,
  row: SettlementBatchRow,
  registryAddress: Hex,
  lookup: TxLookup = defaultLookup,
): Promise<SettlementBatchStatus | null> {
  if (row.status !== 'SUBMITTED' || !row.tx_hash) return null;
  const r = await lookup(row.tx_hash);
  if (!r.ok || !r.value) return null; // not indexed yet / indexer down: stay SUBMITTED
  const tx = r.value;
  if (!txCallsRegistry(tx, registryAddress, SETTLE_ENTRY_POINT)) {
    await store.updateBatch(row.id, 'SUBMITTED', {
      status: 'FAILED',
      block_height: tx.blockHeight,
      error: tx.resultStatus === 'SUCCESS' ? 'transaction does not call registry.settle' : `transaction ${tx.resultStatus ?? 'failed'}`,
    });
    await releaseOffers(store, row);
    return 'FAILED';
  }
  const ok = await store.updateBatch(row.id, 'SUBMITTED', { status: 'CONFIRMED', block_height: tx.blockHeight, error: null });
  if (!ok) return null;
  const offers = await store.offersByIds(row.offer_ids);
  const settlementRows = offers.map((o) => {
    const give = o.gives[0];
    const want = o.wants[0];
    return { batch_id: row.id, offer_id: o.offer_id, funding_amount: give?.amount ?? '0', allocation_amount: want?.amount ?? '0' };
  });
  await store.insertSettlements(settlementRows);
  for (const o of offers) {
    if (o.status !== 'SETTLEMENT_PENDING') {
      console.error('[settlement] offer in confirmed batch has status', o.status, o.offer_id.slice(0, 12));
      continue;
    }
    await store.transition(o.offer_id, o.status, 'SETTLED', {
      status_reason: `settled_in_batch:${row.batch_number}`,
      settled_tx_hash: row.tx_hash,
      settlement_batch_id: row.id,
    });
  }
  return 'CONFIRMED';
}

export interface ReconcileSettlementsResult {
  checked: number;
  confirmed: number;
  failed: number;
}

/** Indexer job: finish every SUBMITTED batch the chain now shows. */
export async function reconcileSettlements(store: OfferStore, lookup: TxLookup = defaultLookup): Promise<ReconcileSettlementsResult> {
  const open = (await store.openBatches()).filter((b) => b.status === 'SUBMITTED');
  const res: ReconcileSettlementsResult = { checked: 0, confirmed: 0, failed: 0 };
  const registries = new Map<string, string | null>();
  for (const b of open) {
    res.checked++;
    if (!registries.has(b.campaign_id)) registries.set(b.campaign_id, (await store.campaignTerms(b.campaign_id))?.registry_address ?? null);
    const reg = registries.get(b.campaign_id);
    if (!reg) continue;
    const s = await confirmIfOnChain(store, b, reg, lookup);
    if (s === 'CONFIRMED') res.confirmed++;
    if (s === 'FAILED') res.failed++;
  }
  return res;
}
