import type { TxRef } from '@/lib/chain/types';
import { apiFetch } from './api';

/**
 * Tell the backend about a finalized tx so it shows in history. The server stores it
 * as pending until its indexer confirms it; failure here never affects the tx itself.
 */
export async function recordTx(campaignId: string, tx: TxRef, milestonePosition?: number): Promise<void> {
  await apiFetch('/api/transactions', {
    method: 'POST',
    json: { campaignId, txHash: tx.txHash, circuit: tx.circuit, ...(milestonePosition !== undefined ? { milestonePosition } : {}) },
  });
}
