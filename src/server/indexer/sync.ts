// Indexer → database sync. Writes ONLY indexer-evidenced facts:
// transactions are upserted as finalized/failed with source='indexer', audit
// events are inserted idempotently (unique campaign_id,event_type,tx_hash).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  confirmationFor,
  fetchContractActions,
  latestContractAction,
  lookupTransaction,
  type IndexedAction,
  type IndexedTransaction,
} from './client';
import type { IndexerEndpoints } from './config';
import { OPERATION_LABELS, type CircuitName } from './types';

export interface ChainFact {
  txHash: string;
  circuit: CircuitName;
  blockHeight: number;
  blockTimestamp: number | null;
  resultStatus: IndexedAction['resultStatus'];
}

export function factsFromTransaction(tx: IndexedTransaction, contractAddress: string): ChainFact[] {
  const addr = contractAddress.toLowerCase();
  const seen = new Set<string>();
  const out: ChainFact[] = [];
  for (const a of tx.actions) {
    if (a.address !== addr || !a.circuit || seen.has(a.circuit)) continue;
    seen.add(a.circuit);
    out.push({ txHash: tx.txHash, circuit: a.circuit, blockHeight: tx.blockHeight, blockTimestamp: tx.blockTimestamp, resultStatus: tx.resultStatus });
  }
  return out;
}

export function factsFromActions(actions: IndexedAction[], contractAddress: string): ChainFact[] {
  const addr = contractAddress.toLowerCase();
  const seen = new Set<string>();
  const out: ChainFact[] = [];
  for (const a of actions) {
    if (a.address !== addr || !a.circuit) continue;
    const k = `${a.txHash}:${a.circuit}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ txHash: a.txHash, circuit: a.circuit, blockHeight: a.blockHeight, blockTimestamp: a.blockTimestamp, resultStatus: a.resultStatus });
  }
  return out;
}

/**
 * Upsert facts for one campaign. milestone_position is omitted from the
 * payload so a client-reported position survives the upsert (PostgREST only
 * updates the columns present). Returns the number of facts written.
 */
export async function writeChainFacts(admin: SupabaseClient, campaignId: string, facts: ChainFact[]): Promise<number> {
  if (facts.length === 0) return 0;
  const now = new Date().toISOString();
  const txRows = facts.map((f) => ({
    campaign_id: campaignId,
    tx_hash: f.txHash,
    circuit_name: f.circuit,
    operation: OPERATION_LABELS[f.circuit],
    confirmation_status: confirmationFor(f.resultStatus),
    block_height: f.blockHeight,
    source: 'indexer' as const,
    finalized_at: f.blockTimestamp ? new Date(f.blockTimestamp * (f.blockTimestamp < 1e12 ? 1000 : 1)).toISOString() : now,
  }));
  const { error: txErr } = await admin.from('transactions').upsert(txRows, { onConflict: 'tx_hash,circuit_name' });
  if (txErr) throw new Error(`transactions upsert failed: ${txErr.code ?? ''} ${txErr.message ?? ''}`.slice(0, 300));

  const events = facts.map((f) => ({
    campaign_id: campaignId,
    event_type: `chain.${f.circuit}`,
    tx_hash: f.txHash,
    metadata: { blockHeight: f.blockHeight, resultStatus: f.resultStatus ?? 'SYSTEM', source: 'indexer' },
  }));
  const { error: evErr } = await admin
    .from('audit_events')
    .upsert(events, { onConflict: 'campaign_id,event_type,tx_hash', ignoreDuplicates: true });
  if (evErr) throw new Error(`audit_events insert failed: ${evErr.code ?? ''} ${evErr.message ?? ''}`.slice(0, 300));
  return facts.length;
}

export interface SyncCampaignResult {
  campaignId: string;
  facts: number;
  complete: boolean;
  lastBlockHeight: number | null;
  error?: string;
}

/** Sync one live campaign from its cursor to the latest contract action. */
export async function syncCampaign(
  admin: SupabaseClient,
  campaign: { id: string; contract_address: string },
  opts: { endpoints?: IndexerEndpoints | null; timeoutMs?: number } = {},
): Promise<SyncCampaignResult> {
  const { data: cursor, error: cErr } = await admin
    .from('indexer_cursors')
    .select('last_block_height,last_tx_hash')
    .eq('campaign_id', campaign.id)
    .maybeSingle();
  if (cErr) return { campaignId: campaign.id, facts: 0, complete: false, lastBlockHeight: null, error: 'cursor read failed' };
  const from = Number(cursor?.last_block_height ?? 0);

  const latest = await latestContractAction(campaign.contract_address, { endpoints: opts.endpoints });
  if (!latest.ok) return { campaignId: campaign.id, facts: 0, complete: false, lastBlockHeight: from, error: latest.error.message };
  if (!latest.value) return { campaignId: campaign.id, facts: 0, complete: true, lastBlockHeight: from, error: 'contract not found on indexer' };
  if (cursor?.last_tx_hash === latest.value.txHash && latest.value.blockHeight <= from) {
    return { campaignId: campaign.id, facts: 0, complete: true, lastBlockHeight: from };
  }

  const r = await fetchContractActions(campaign.contract_address, from, latest.value.txHash, {
    endpoints: opts.endpoints,
    timeoutMs: opts.timeoutMs,
  });
  if (!r.ok) return { campaignId: campaign.id, facts: 0, complete: false, lastBlockHeight: from, error: r.error.message };

  const facts = factsFromActions(r.value.actions, campaign.contract_address);
  const written = await writeChainFacts(admin, campaign.id, facts);
  const maxHeight = r.value.actions.reduce((m, a) => Math.max(m, a.blockHeight), from);
  const lastTx = r.value.actions.length ? r.value.actions[r.value.actions.length - 1]!.txHash : (cursor?.last_tx_hash ?? null);
  // Re-scan the last block next time (inclusive cursor): idempotent writes make that safe.
  const { error: upErr } = await admin.from('indexer_cursors').upsert(
    {
      campaign_id: campaign.id,
      contract_address: campaign.contract_address,
      last_block_height: maxHeight,
      last_tx_hash: lastTx,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'campaign_id' },
  );
  if (upErr) return { campaignId: campaign.id, facts: written, complete: false, lastBlockHeight: maxHeight, error: 'cursor write failed' };
  return { campaignId: campaign.id, facts: written, complete: r.value.complete, lastBlockHeight: maxHeight };
}

export interface ReconcileResult {
  checked: number;
  finalized: number;
  removed: number;
}

/**
 * Re-check client-reported pending rows one by one. Rows the indexer proves
 * are not a call of that circuit on that campaign's contract are deleted (a
 * client report is never evidence); rows still unknown after `expireAfterMs`
 * are deleted as stale. Everything else stays pending.
 */
export async function reconcilePending(
  admin: SupabaseClient,
  opts: { endpoints?: IndexerEndpoints | null; limit?: number; expireAfterMs?: number; now?: number } = {},
): Promise<ReconcileResult> {
  const now = opts.now ?? Date.now();
  const expire = opts.expireAfterMs ?? 24 * 60 * 60 * 1000;
  const { data, error } = await admin
    .from('transactions')
    .select('id,campaign_id,tx_hash,circuit_name,created_at,campaigns!inner(contract_address)')
    .eq('confirmation_status', 'pending')
    .order('created_at', { ascending: true })
    .limit(opts.limit ?? 200);
  if (error) throw new Error(`pending read failed: ${error.code ?? ''}`);
  const res: ReconcileResult = { checked: 0, finalized: 0, removed: 0 };
  for (const row of (data ?? []) as unknown as {
    id: string;
    campaign_id: string;
    tx_hash: string;
    circuit_name: CircuitName;
    created_at: string;
    campaigns: { contract_address: string | null } | { contract_address: string | null }[];
  }[]) {
    res.checked++;
    const c = Array.isArray(row.campaigns) ? row.campaigns[0] : row.campaigns;
    const address = c?.contract_address;
    if (!address) continue;
    const r = await lookupTransaction(row.tx_hash, { endpoints: opts.endpoints, timeoutMs: 8000 });
    if (!r.ok) continue;
    if (r.value) {
      const facts = factsFromTransaction(r.value, address);
      if (facts.some((f) => f.circuit === row.circuit_name)) {
        await writeChainFacts(admin, row.campaign_id, facts);
        res.finalized++;
      } else {
        await admin.from('transactions').delete().eq('id', row.id).eq('confirmation_status', 'pending');
        res.removed++;
      }
    } else if (now - Date.parse(row.created_at) > expire) {
      await admin.from('transactions').delete().eq('id', row.id).eq('confirmation_status', 'pending');
      res.removed++;
    }
  }
  return res;
}
