// Server-side (Node) reader of OpenPalmRegistry public state via the Midnight
// indexer. SEAM (docs/AGENT_OWNERSHIP.md):
//
//   readCampaignTerms(registryAddr, campaignId)      → Result<RegistryCampaignTerms>   (⊇ CampaignTerms)
//   readCampaignChainState(registryAddr, campaignId) → Result<RegistryCampaignChainState>
//   allocationColorFor(registryAddr, campaignId)     → Hex   (pure, rawTokenType)
//   readFeeVaults(registryAddr)                      → platform fee vault per funding colour
//
// Same consistency rule as read-core.ts: read the indexer's latest height
// first, then the contract state AT that height, so observedAtBlock is exact.
// Nothing is ever fabricated: unreachable indexer ⇒ INDEXER_UNAVAILABLE.
import type { Hex, NetworkId, Result } from '@/lib/chain/types';
import type { PublicDataProvider } from '@midnight-ntwrk/midnight-js-types';
import { getMidnightConfig, type NetworkConfig } from '../config';
import { isHex, normalizeHex } from '../encoding';
import { fail, ok, toChainError } from '../errors';
import { latestBlockHeight } from '../read-core';
import { registryLedger, type RegistryLedger } from './registry-contract';
import {
  CampaignNotRegistered,
  mapFeeVaults,
  mapRegistryChainState,
  mapRegistryTerms,
  type RegistryCampaignChainState,
  type RegistryCampaignTerms,
} from './registry-state';
import { runtimeState } from '../handles';

export { allocationColorFor, feeFor } from './registry-contract';
export type { RegistryCampaignChainState, RegistryCampaignTerms } from './registry-state';

export interface ReadRegistryOptions {
  config?: NetworkConfig;
  /** Injected provider (tests, or a caller that already has one). */
  provider?: PublicDataProvider;
  /** Display symbol for the allocation token (app metadata; not on chain). */
  symbol?: string;
}

let cached: { key: string; provider: PublicDataProvider } | null = null;

async function providerFor(config: NetworkConfig): Promise<PublicDataProvider> {
  const key = `${config.indexer} ${config.indexerWS}`;
  if (cached?.key === key) return cached.provider;
  const { indexerPublicDataProvider } = await import('@midnight-ntwrk/midnight-js-indexer-public-data-provider');
  const provider = indexerPublicDataProvider(config.indexer, config.indexerWS);
  cached = { key, provider };
  return provider;
}

interface Snapshot {
  ledger: RegistryLedger;
  registry: Hex;
  network: NetworkId;
  observedAtBlock: number | null;
}

async function snapshot(registryAddress: string, opts: ReadRegistryOptions): Promise<Result<Snapshot>> {
  if (typeof registryAddress !== 'string' || !isHex(registryAddress, 32)) {
    return fail('NOT_FOUND', 'That is not a valid registry address.');
  }
  let config: NetworkConfig;
  try {
    config = opts.config ?? getMidnightConfig({ requireProjectId: true });
  } catch (e) {
    return fail('INDEXER_UNAVAILABLE', 'The Midnight network is not configured on the server.', String(e));
  }
  const registry = normalizeHex(registryAddress);
  try {
    const provider = opts.provider ?? (await providerFor(config));
    const h = await latestBlockHeight(config.indexer);
    if (h === 'unreachable') return fail('INDEXER_UNAVAILABLE', 'The Midnight indexer is not reachable.');
    const state = await provider.queryContractState(registry, h === null ? undefined : { type: 'blockHeight', blockHeight: h });
    if (!state) return fail('NOT_FOUND', 'No contract exists at that address on this network.');
    let ledger: RegistryLedger;
    try {
      ledger = registryLedger(runtimeState(state).data);
    } catch (e) {
      return fail('NOT_FOUND', 'The contract at that address is not an OpenPalm registry.', String(e));
    }
    return ok({ ledger, registry, network: config.networkId, observedAtBlock: h });
  } catch (e) {
    const err = toChainError(e, 'Could not read the registry from the indexer.');
    return { ok: false, error: err.code === 'UNKNOWN' ? { ...err, code: 'INDEXER_UNAVAILABLE' } : err };
  }
}

function badId(campaignId: string): Result<never> | null {
  return typeof campaignId === 'string' && isHex(campaignId, 32) ? null : fail('NOT_FOUND', 'That is not a valid campaign id.');
}

function mapped<T>(f: () => T): Result<T> {
  try {
    return ok(f());
  } catch (e) {
    if (e instanceof CampaignNotRegistered) return fail('NOT_FOUND', 'That campaign is not registered on this registry.');
    return fail('UNKNOWN', 'Could not decode the registry state.', String(e));
  }
}

export async function readCampaignTerms(
  registryAddress: Hex,
  campaignId: Hex,
  opts: ReadRegistryOptions = {},
): Promise<Result<RegistryCampaignTerms>> {
  const bad = badId(campaignId);
  if (bad) return bad;
  const s = await snapshot(registryAddress, opts);
  if (!s.ok) return s;
  const { ledger, registry, network } = s.value;
  return mapped(() => mapRegistryTerms(ledger, campaignId, { registryAddress: registry, network }, { symbol: opts.symbol }));
}

export async function readCampaignChainState(
  registryAddress: Hex,
  campaignId: Hex,
  opts: ReadRegistryOptions = {},
): Promise<Result<RegistryCampaignChainState>> {
  const bad = badId(campaignId);
  if (bad) return bad;
  const s = await snapshot(registryAddress, opts);
  if (!s.ok) return s;
  const { ledger, registry, network, observedAtBlock } = s.value;
  return mapped(() => mapRegistryChainState(ledger, campaignId, { registryAddress: registry, network, observedAtBlock }));
}

export async function readFeeVaults(
  registryAddress: Hex,
  opts: ReadRegistryOptions = {},
): Promise<Result<{ observedAtBlock: number | null; vaults: ReturnType<typeof mapFeeVaults> }>> {
  const s = await snapshot(registryAddress, opts);
  if (!s.ok) return s;
  return mapped(() => ({ observedAtBlock: s.value.observedAtBlock, vaults: mapFeeVaults(s.value.ledger) }));
}
