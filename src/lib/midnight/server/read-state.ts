// Server-side (Node) reader of a CampaignEscrow's public state, via the
// Midnight indexer. Used by API routes (/api/chain/state/[address], deploy
// verification, evidence commitment checks) and the indexer job.
//
//   readCampaignState(address) → Result<CampaignOnChainState>
//
// Bigints stay bigints; use stateToJson() from '../state' for HTTP bodies.
import type { CampaignOnChainState, Result } from '@/lib/chain/types';
import type { PublicDataProvider } from '@midnight-ntwrk/midnight-js-types';
import { getMidnightConfig, type NetworkConfig } from '../config';
import { isHex } from '../encoding';
import { fail } from '../errors';
import { readStateVia } from '../read-core';

export { latestBlockHeight } from '../read-core';
export { stateToJson } from '../state';

let cached: { key: string; provider: PublicDataProvider } | null = null;

async function providerFor(config: NetworkConfig): Promise<PublicDataProvider> {
  const key = `${config.indexer} ${config.indexerWS}`;
  if (cached?.key === key) return cached.provider;
  const { indexerPublicDataProvider } = await import('@midnight-ntwrk/midnight-js-indexer-public-data-provider');
  const provider = indexerPublicDataProvider(config.indexer, config.indexerWS);
  cached = { key, provider };
  return provider;
}

export async function readCampaignState(
  address: string,
  opts: { config?: NetworkConfig } = {},
): Promise<Result<CampaignOnChainState>> {
  if (typeof address !== 'string' || !isHex(address, 32)) {
    return fail('NOT_FOUND', 'That is not a valid contract address.');
  }
  let config: NetworkConfig;
  try {
    config = opts.config ?? getMidnightConfig({ requireProjectId: true });
  } catch (e) {
    return fail('INDEXER_UNAVAILABLE', 'The Midnight network is not configured on the server.', String(e));
  }
  return readStateVia(await providerFor(config), config.indexer, address, config.networkId);
}
