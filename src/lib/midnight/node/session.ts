// Node-only: one headless wallet + provider sets, exactly like the
// private-tip-jar devnet test (testkit-js FluentWalletBuilder, local proof
// server, NodeZkConfigProvider). Used by scripts/deploy/* and tests/devnet.
import path from 'node:path';
import { WebSocket } from 'ws';
import pino, { type Logger } from 'pino';
import { setNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import type { MidnightProviders } from '@midnight-ntwrk/midnight-js-types';
import type { EnvironmentConfiguration } from '@midnight-ntwrk/testkit-js';
import { getMidnightConfig, redactUrl, type MidnightNetwork, type NetworkConfig } from '../config';
import { memoryPrivateStateProvider } from '../memory-private-state';
import {
  LOCAL_SEEDS,
  MidnightWalletProvider,
  resolveSecret,
  syncWallet,
  waitForDust,
  waitForNightThenDust,
  type WalletSecret,
} from './wallet';

// GraphQL subscriptions in Node need a global WebSocket (tip-jar test does the same).
(globalThis as { WebSocket?: unknown }).WebSocket ??= WebSocket;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NodeProviders = MidnightProviders<any, string, any>;

export const MANAGED_DIR = path.resolve(process.cwd(), 'contracts', 'managed');
export const ESCROW_ZK_DIR = path.join(MANAGED_DIR, 'CampaignEscrow');
export const TOKEN_ZK_DIR = path.join(MANAGED_DIR, 'MockShieldedUSD');

export function makeLogger(): Logger {
  return pino({ level: process.env.LOG_LEVEL ?? 'info' });
}

export function envConfigOf(c: NetworkConfig): EnvironmentConfiguration {
  return {
    walletNetworkId: c.networkId,
    networkId: c.networkId,
    indexer: c.indexer,
    indexerWS: c.indexerWS,
    node: c.node,
    nodeWS: c.nodeWS,
    faucet: c.faucet,
    proofServer: c.proofServer,
  } as EnvironmentConfiguration;
}

export function buildNodeProviders(w: MidnightWalletProvider, zkDir: string, c: NetworkConfig): NodeProviders {
  const zkConfigProvider = new NodeZkConfigProvider<string>(zkDir);
  return {
    privateStateProvider: memoryPrivateStateProvider(),
    publicDataProvider: indexerPublicDataProvider(c.indexer, c.indexerWS),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(c.proofServer, zkConfigProvider),
    walletProvider: w,
    midnightProvider: w,
  } as NodeProviders;
}

export interface NodeSession {
  config: NetworkConfig;
  wallet: MidnightWalletProvider;
  logger: Logger;
  providers(zkDir: string): NodeProviders;
  stop(): Promise<void>;
}

export async function openNodeSession(
  opts: { network?: MidnightNetwork; secret?: WalletSecret; localRole?: keyof typeof LOCAL_SEEDS; logger?: Logger } = {},
): Promise<NodeSession> {
  const logger = opts.logger ?? makeLogger();
  const config = getMidnightConfig({ network: opts.network, requireProjectId: true });
  setNetworkId(config.networkId);
  const env = envConfigOf(config);
  logger.info(`Network ${config.network} (${config.networkId}); indexer ${redactUrl(config.indexer)}; proof server ${config.proofServer}`);

  const secret = opts.secret ?? resolveSecret(config.network, opts.localRole ?? 'ALICE');
  const wallet = await MidnightWalletProvider.build(logger, env, secret);
  await wallet.start();
  const isRemote = config.network !== 'local';
  await syncWallet(logger, wallet.wallet, isRemote ? 60 * 60_000 : 10 * 60_000);
  if (isRemote) {
    await waitForNightThenDust(logger, wallet.wallet, wallet.unshieldedKeystore, env, config.faucet);
  } else {
    await waitForDust(logger, wallet.wallet, 1, 180_000, config.indexer);
  }
  return {
    config,
    wallet,
    logger,
    providers: (zkDir) => buildNodeProviders(wallet, zkDir, config),
    stop: () => wallet.stop(),
  };
}
