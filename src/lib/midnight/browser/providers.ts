// Browser MidnightProviders for one DApp Connector 4.x wallet connection.
// Mirrors ~/midnight-examples/examples/shielded-chips/ui/src/midnight/providers.ts:
//   publicDataProvider   indexer URIs from the wallet's own configuration
//   zkConfigProvider     FetchZkConfigProvider → /zk/<Contract>/{keys,zkir}
//   proofProvider        the wallet proves (dapp-connector-proof-provider)
//   privateStateProvider in-memory; rebuilt from the local vault before every call
//   wallet/midnight      the wallet, via the DApp Connector API
'use client';

import type { ConnectedAPI } from '@midnight-ntwrk/dapp-connector-api';
import { dappConnectorProofProvider } from '@midnight-ntwrk/midnight-js-dapp-connector-proof-provider';
import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { CostModel, Transaction, type FinalizedTransaction } from '@midnight-ntwrk/midnight-js-protocol/v9';
import {
  createLedger9MidnightProvider,
  createLedger9WalletProvider,
  type MidnightProviders,
  type PrivateStateProvider,
  type ProofProvider,
  type PublicDataProvider,
} from '@midnight-ntwrk/midnight-js-types';
import { parseCoinPublicKeyToHex, parseEncPublicKeyToHex } from '@midnight-ntwrk/midnight-js-utils';
import type { OnStage } from '@/lib/chain/types';
import { fromHex, toHex } from '../encoding';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyProviders = MidnightProviders<any>;

export function browserPublicDataProvider(indexer: string, indexerWS: string): PublicDataProvider {
  // The browser build of isomorphic-ws has only a default export, so pass the
  // browser's WebSocket explicitly (see the shielded-chips UI note).
  return indexerPublicDataProvider(
    indexer,
    indexerWS,
    window.WebSocket as unknown as Parameters<typeof indexerPublicDataProvider>[2],
  );
}

export { memoryPrivateStateProvider } from '../memory-private-state';

export interface WalletKeys {
  coinPublicKey: string;
  encryptionPublicKey: string;
}

export async function walletKeys(api: ConnectedAPI, networkId: string): Promise<WalletKeys & { shieldedAddress: string }> {
  const a = await api.getShieldedAddresses();
  return {
    shieldedAddress: a.shieldedAddress,
    coinPublicKey: parseCoinPublicKeyToHex(a.shieldedCoinPublicKey, networkId),
    encryptionPublicKey: parseEncPublicKeyToHex(a.shieldedEncryptionPublicKey, networkId),
  };
}

export async function createBrowserProviders(
  api: ConnectedAPI,
  keys: WalletKeys,
  zkPath: string,
  publicDataProvider: PublicDataProvider,
  privateStateProvider: PrivateStateProvider<string, unknown>,
  proofServerUrl?: string,
  networkId?: string,
): Promise<AnyProviders> {
  const zkConfigProvider = new FetchZkConfigProvider<string>(new URL(zkPath, window.location.origin).toString(), {
    fetchFunc: fetch.bind(window),
  });
  const proofProvider: ProofProvider = proofServerUrl
    ? httpClientProofProvider(proofServerUrl, zkConfigProvider)
    : await dappConnectorProofProvider(api, zkConfigProvider, CostModel.initialCostModel());

  // midnight-js 5 providers are era-tagged; these lift Ledger 9-only
  // implementations into them (pattern: midnight-examples shielded-chips UI).
  const walletProvider = createLedger9WalletProvider({
    getCoinPublicKey: () => keys.coinPublicKey,
    getEncryptionPublicKey: () => keys.encryptionPublicKey,
    // The wallet adds fee (DUST) and token inputs, change, signs and binds.
    balanceTx: async (tx) => {
      const { tx: balanced } = await api.balanceUnsealedTransaction(toHex(tx.serialize()));
      return Transaction.deserialize('signature', 'proof', 'binding', fromHex(balanced)) satisfies FinalizedTransaction;
    },
  });

  const midnightProvider = createLedger9MidnightProvider(async (handle) => {
    const bytes = handle.serialize();
    await api.submitTransaction(toHex(bytes));
    const [txId] = Transaction.deserialize('signature', 'proof', 'binding', bytes).identifiers();
    if (!txId) throw new Error('Submitted transaction has no identifier');
    return txId;
  });

  return {
    privateStateProvider,
    publicDataProvider,
    zkConfigProvider,
    proofProvider,
    walletProvider,
    midnightProvider,
    config: { networkId: networkId ?? 'preview', ttlSeconds: 3600 },
  } as AnyProviders;
}

/** Same providers, reporting progress through onStage (keeps each provider's supportedEras). */
export function withStages(p: AnyProviders, onStage?: OnStage): AnyProviders {
  if (!onStage) return p;
  return {
    ...p,
    proofProvider: {
      supportedEras: p.proofProvider.supportedEras,
      proveTx: async (tx, cfg) => {
        onStage('proving');
        return p.proofProvider.proveTx(tx, cfg);
      },
    },
    walletProvider: {
      supportedEras: p.walletProvider.supportedEras,
      getCoinPublicKey: () => p.walletProvider.getCoinPublicKey(),
      getEncryptionPublicKey: () => p.walletProvider.getEncryptionPublicKey(),
      balanceTx: async (tx, ttl) => {
        onStage('awaiting-signature');
        return p.walletProvider.balanceTx(tx, ttl);
      },
    },
    midnightProvider: {
      supportedEras: p.midnightProvider.supportedEras,
      submitTx: async (tx) => {
        onStage('submitting');
        const id = await p.midnightProvider.submitTx(tx);
        onStage('confirming');
        return id;
      },
    },
  } as AnyProviders;
}
