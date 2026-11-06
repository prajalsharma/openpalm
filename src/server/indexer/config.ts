// Midnight indexer endpoints (GraphQL v4). Same URLs as ~/midnight-examples
// (examples/private-tip-jar/src/config.ts). Preprod goes through Blockfrost and
// carries the project id as a query parameter: never log these URLs.
import type { NetworkId } from '@/lib/chain/types';

export interface IndexerEndpoints {
  network: NetworkId;
  http: string;
  ws: string;
}

function withBlockfrostKey(url: string, projectId: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}project_id=${encodeURIComponent(projectId)}`;
}

export function networkFromEnv(): NetworkId {
  const n = (process.env.NEXT_PUBLIC_MIDNIGHT_NETWORK ?? 'local').trim();
  if (n === 'preview' || n === 'preprod') return n;
  return 'undeployed';
}

/** null when the network needs a Blockfrost project id that is not set. */
export function getIndexerEndpoints(): IndexerEndpoints | null {
  const network = networkFromEnv();
  const httpOverride = process.env.MIDNIGHT_INDEXER_URL?.trim();
  const wsOverride = process.env.MIDNIGHT_INDEXER_WS_URL?.trim();
  if (httpOverride && wsOverride) return { network, http: httpOverride, ws: wsOverride };
  switch (network) {
    case 'preview':
      return {
        network,
        http: 'https://indexer.preview.midnight.network/api/v4/graphql',
        ws: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
      };
    case 'preprod': {
      const pid = process.env.BLOCKFROST_PROJECT_ID?.trim();
      if (!pid) return null;
      return {
        network,
        http: withBlockfrostKey('https://midnight-preprod.blockfrost.io/api/v0', pid),
        ws: withBlockfrostKey('wss://midnight-preprod.blockfrost.io/api/v0/ws', pid),
      };
    }
    default:
      return { network, http: 'http://127.0.0.1:8088/api/v4/graphql', ws: 'ws://127.0.0.1:8088/api/v4/graphql/ws' };
  }
}
