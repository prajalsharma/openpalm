// Read + decode a CampaignEscrow's public state through any PublicDataProvider.
// Shared by the server reader (Node) and the browser adapter.
import type { CampaignOnChainState, NetworkId, Result } from '@/lib/chain/types';
import type { PublicDataProvider } from '@midnight-ntwrk/midnight-js-types';
import { isHex, normalizeHex } from './encoding';
import { fail, ok, toChainError } from './errors';
import { mapLedgerToState } from './state';
import { runtimeState } from './handles';

/**
 * The indexer's latest block height (null if the answer has none), or
 * 'unreachable' when the indexer can't be contacted at all.
 */
export async function latestBlockHeight(indexerUrl: string, timeoutMs = 10_000): Promise<number | null | 'unreachable'> {
  let res: Response;
  try {
    res = await fetch(indexerUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ block { height } }' }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
  } catch {
    return 'unreachable';
  }
  try {
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { block?: { height?: number } } };
    const h = body.data?.block?.height;
    return typeof h === 'number' ? h : null;
  } catch {
    return null;
  }
}

/**
 * A consistent snapshot: the indexer's latest height first, then the contract
 * state AT that height, so `observedAtBlock` is exact.
 */
export async function readStateVia(
  provider: PublicDataProvider,
  indexerUrl: string,
  address: string,
  network: NetworkId,
): Promise<Result<CampaignOnChainState>> {
  if (typeof address !== 'string' || !isHex(address, 32)) {
    return fail('NOT_FOUND', 'That is not a valid contract address.');
  }
  const addr = normalizeHex(address);
  try {
    const { ledger } = await import('../../../contracts/managed/CampaignEscrow/contract/index.js');
    const h = await latestBlockHeight(indexerUrl);
    if (h === 'unreachable') return fail('INDEXER_UNAVAILABLE', 'The Midnight indexer is not reachable.');
    const state = await provider.queryContractState(addr, h === null ? undefined : { type: 'blockHeight', blockHeight: h });
    if (!state) return fail('NOT_FOUND', 'No contract exists at that address on this network.');
    let decoded;
    try {
      decoded = ledger(runtimeState(state).data);
    } catch (e) {
      return fail('NOT_FOUND', 'The contract at that address is not an OpenPalm campaign.', String(e));
    }
    return ok(mapLedgerToState(decoded, { address: addr, network, observedAtBlock: h }));
  } catch (e) {
    const err = toChainError(e, 'Could not read the campaign from the indexer.');
    return { ok: false, error: err.code === 'UNKNOWN' ? { ...err, code: 'INDEXER_UNAVAILABLE' } : err };
  }
}
