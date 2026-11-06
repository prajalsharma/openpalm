// Midnight network configuration, from env.
//
// Endpoints are exactly those in ~/midnight-examples/toolchain.json
// ("networks"). Preprod goes through Blockfrost, which needs a project id; it
// rides along as a `project_id` query parameter (the official examples'
// pattern) and is read from BLOCKFROST_PROJECT_ID at runtime. It is a server /
// script secret: the browser never sees it, so in the browser a preprod
// config has `indexerUsable: false` and reads go through the wallet's own
// indexer or the server route.

import type { NetworkId } from '@/lib/chain/types';

export type MidnightNetwork = 'local' | 'preview' | 'preprod';

export interface NetworkConfig {
  network: MidnightNetwork;
  networkId: NetworkId;
  node: string;
  nodeWS: string;
  indexer: string;
  indexerWS: string;
  proofServer: string;
  faucet: string;
  /** False when the endpoints need a project id we don't have (browser on preprod). */
  indexerUsable: boolean;
}

const ENDPOINTS: Record<MidnightNetwork, Omit<NetworkConfig, 'network' | 'proofServer' | 'indexerUsable'>> = {
  local: {
    networkId: 'undeployed',
    node: 'http://127.0.0.1:9944',
    nodeWS: 'ws://127.0.0.1:9944',
    indexer: 'http://127.0.0.1:8088/api/v4/graphql',
    indexerWS: 'ws://127.0.0.1:8088/api/v4/graphql/ws',
    faucet: '',
  },
  preview: {
    networkId: 'preview',
    node: 'https://rpc.preview.midnight.network',
    nodeWS: 'wss://rpc.preview.midnight.network',
    indexer: 'https://indexer.preview.midnight.network/api/v4/graphql',
    indexerWS: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
    faucet: 'https://midnight-tmnight-preview.nethermind.dev/',
  },
  preprod: {
    networkId: 'preprod',
    node: 'https://rpc.midnight-preprod.blockfrost.io',
    nodeWS: 'wss://rpc.midnight-preprod.blockfrost.io',
    indexer: 'https://midnight-preprod.blockfrost.io/api/v0',
    indexerWS: 'wss://midnight-preprod.blockfrost.io/api/v0/ws',
    faucet: 'https://midnight-tmnight-preprod.nethermind.dev/',
  },
};

export const DEFAULT_PROOF_SERVER = 'http://127.0.0.1:6300';

function parseNetwork(v: string | undefined): MidnightNetwork {
  const n = (v ?? 'local').trim();
  if (n === 'local' || n === 'preview' || n === 'preprod') return n;
  throw new Error(`Unknown Midnight network "${n}". Use local, preview or preprod.`);
}

/**
 * The configured network. Node scripts may override with MIDNIGHT_NETWORK
 * (as the devnet test scripts do); the app uses NEXT_PUBLIC_MIDNIGHT_NETWORK,
 * which Next inlines into the browser bundle (literal access required).
 */
export function getNetworkName(): MidnightNetwork {
  const scriptOverride = typeof window === 'undefined' ? process.env.MIDNIGHT_NETWORK : undefined;
  return parseNetwork(scriptOverride || process.env.NEXT_PUBLIC_MIDNIGHT_NETWORK);
}

export function networkIdOf(network: MidnightNetwork): NetworkId {
  return ENDPOINTS[network].networkId;
}

function withBlockfrostKey(url: string, projectId: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}project_id=${encodeURIComponent(projectId)}`;
}

/**
 * Full config for `network` (default: the configured one).
 * `requireProjectId` (server/scripts): throw on preprod without BLOCKFROST_PROJECT_ID.
 */
export function getMidnightConfig(
  opts: { network?: MidnightNetwork; requireProjectId?: boolean } = {},
): NetworkConfig {
  const network = opts.network ?? getNetworkName();
  const base = ENDPOINTS[network];
  const proofServer =
    (typeof window === 'undefined' ? process.env.PROOF_SERVER_URL || process.env.MIDNIGHT_PROOF_SERVER : undefined) ||
    DEFAULT_PROOF_SERVER;
  if (network !== 'preprod') return { network, ...base, proofServer, indexerUsable: true };

  const projectId = typeof window === 'undefined' ? process.env.BLOCKFROST_PROJECT_ID?.trim() : undefined;
  if (!projectId) {
    if (opts.requireProjectId) {
      throw new Error('BLOCKFROST_PROJECT_ID is not set; it is required for preprod.');
    }
    return { network, ...base, proofServer, indexerUsable: false };
  }
  return {
    network,
    ...base,
    node: withBlockfrostKey(base.node, projectId),
    nodeWS: withBlockfrostKey(base.nodeWS, projectId),
    indexer: withBlockfrostKey(base.indexer, projectId),
    indexerWS: withBlockfrostKey(base.indexerWS, projectId),
    proofServer,
    indexerUsable: true,
  };
}

/** A URL safe to log: strips the Blockfrost project id. */
export function redactUrl(url: string): string {
  return url.replace(/project_id=[^&]+/g, 'project_id=***');
}
