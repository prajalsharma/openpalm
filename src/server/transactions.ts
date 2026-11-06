// POST /api/transactions logic. A client report is never proof: it is stored
// `pending` unless the indexer (inline lookup) already shows the tx calling
// this campaign's contract with that circuit, in which case it is written as
// an indexer fact (finalized / failed). Idempotent on (tx_hash, circuit_name).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChainTransaction } from '@/types/domain';
import { TRANSACTION_COLUMNS } from '@/lib/database/columns';
import { toChainTransaction } from '@/lib/database/mappers';
import type { TransactionRow } from '@/lib/database/rows';
import { HttpError, dbError } from './http';
import { lookupTransaction as defaultLookup } from './indexer/client';
import { factsFromTransaction, writeChainFacts } from './indexer/sync';
import { OPERATION_LABELS, type CircuitName } from './indexer/types';

export interface ReportInput {
  campaignId: string;
  txHash: string;
  circuit: CircuitName;
  milestonePosition?: 0 | 1 | 2;
}

export interface ReportDeps {
  admin: SupabaseClient;
  reporterId: string | null;
  lookup?: typeof defaultLookup;
}

async function readRow(admin: SupabaseClient, txHash: string, circuit: string): Promise<TransactionRow | null> {
  const { data, error } = await admin
    .from('transactions')
    .select(TRANSACTION_COLUMNS)
    .eq('tx_hash', txHash)
    .eq('circuit_name', circuit)
    .maybeSingle();
  if (error) dbError('transaction read', error);
  return (data as unknown as TransactionRow | null) ?? null;
}

export async function reportTransaction(
  input: ReportInput,
  deps: ReportDeps,
): Promise<{ transaction: ChainTransaction; created: boolean }> {
  const { admin } = deps;
  const lookup = deps.lookup ?? defaultLookup;

  const { data: c, error: cErr } = await admin
    .from('campaigns')
    .select('id,contract_address,app_status')
    .eq('id', input.campaignId)
    .maybeSingle();
  if (cErr) dbError('campaign read', cErr);
  if (!c || !['live', 'suspended'].includes(c.app_status as string)) {
    throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  }
  const address = c.contract_address as string | null;
  if (!address) throw new HttpError(409, 'INVALID_STATE', 'This campaign has no deployed contract.');
  if (input.circuit === 'mint') {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Test-token mints are not campaign transactions.');
  }

  const existing = await readRow(admin, input.txHash, input.circuit);
  if (existing) {
    if (existing.campaign_id !== input.campaignId) {
      throw new HttpError(409, 'CONFLICT', 'That transaction is already recorded for a different campaign.');
    }
    if (existing.confirmation_status !== 'pending') return { transaction: toChainTransaction(existing), created: false };
  }

  const found = await lookup(input.txHash, { timeoutMs: 4000 });
  if (found.ok && found.value) {
    const facts = factsFromTransaction(found.value, address);
    if (!facts.some((f) => f.circuit === input.circuit)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That transaction does not call this campaign’s contract with that action.');
    }
    await writeChainFacts(admin, input.campaignId, facts);
    if (input.milestonePosition !== undefined) {
      await admin
        .from('transactions')
        .update({ milestone_position: input.milestonePosition })
        .eq('tx_hash', input.txHash)
        .eq('circuit_name', input.circuit)
        .is('milestone_position', null);
    }
    const row = await readRow(admin, input.txHash, input.circuit);
    if (!row) throw new HttpError(500, 'INTERNAL', 'Transaction could not be recorded.');
    return { transaction: toChainTransaction(row), created: !existing };
  }

  if (existing) return { transaction: toChainTransaction(existing), created: false };

  // Not indexed yet (or indexer unreachable): store as pending; the indexer job decides.
  const { error } = await admin.from('transactions').upsert(
    {
      campaign_id: input.campaignId,
      tx_hash: input.txHash,
      circuit_name: input.circuit,
      operation: OPERATION_LABELS[input.circuit],
      milestone_position: input.milestonePosition ?? null,
      confirmation_status: 'pending',
      source: 'client',
      reported_by: deps.reporterId,
    },
    { onConflict: 'tx_hash,circuit_name', ignoreDuplicates: true },
  );
  if (error) dbError('transaction insert', error);
  const row = await readRow(admin, input.txHash, input.circuit);
  if (!row) throw new HttpError(500, 'INTERNAL', 'Transaction could not be recorded.');
  if (row.campaign_id !== input.campaignId) {
    throw new HttpError(409, 'CONFLICT', 'That transaction is already recorded for a different campaign.');
  }
  return { transaction: toChainTransaction(row), created: true };
}
