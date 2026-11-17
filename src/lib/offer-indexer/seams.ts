// Seams to Agent 2's modules (docs/AGENT_OWNERSHIP.md):
//   * registry reader    src/lib/midnight/server/read-registry.ts  (static import)
//   * settlement engine  src/lib/settlement/engine.ts createSettlementEngine(deps)
//
// The engine needs deps this module cannot invent: `loadCampaign` is built
// here from the registry reader; `executionDeps` (settler wallet, providers,
// proof server) is wired by whoever owns the settler wallet via
// registerSettlementExecution(). Until then the engine PLANS but reports
// canExecute=false, and the settle route leaves batches PLANNED (never FAILED,
// never SETTLED). Routes turn a missing reader into HTTP 503 — never fake state.
import type { Hex, Result } from '@/lib/chain/types';
import { readCampaignChainState, readCampaignTerms } from '@/lib/midnight/server/read-registry';
import { createSettlementEngine, type ExecuteDeps } from '@/lib/settlement/engine';
import type { CampaignTerms, DecodedOffer, ReviewerAttestation, SettlementBatch, SettlementRequest } from '@/types/offers';
import type { LivenessSource } from './liveness';

export interface SettlementEngine {
  planBatches(req: SettlementRequest, offers: DecodedOffer[], live: LivenessSource): Promise<SettlementBatch[]>;
  /** Resolves after the batch is CONFIRMED on chain (or FAILED/ABANDONED). */
  executeBatch(batch: SettlementBatch): Promise<SettlementBatch>;
  /** false when execution deps (settler wallet) are not wired on this server. */
  canExecute?: boolean;
}

/** Public per-campaign registry state (subset of Agent 2's RegistryCampaignChainState). */
export interface CampaignChainState {
  campaignId: Hex;
  registryAddress: Hex;
  settledFunding: bigint;
  settledAllocation: bigint;
  vaultValue: bigint;
  locked: boolean;
  suspended: boolean;
  attestations: ReviewerAttestation[];
  observedAtBlock: number | null;
}

export interface RegistryReader {
  readCampaignTerms(registryAddress: Hex, campaignId: Hex): Promise<Result<CampaignTerms>>;
  readCampaignChainState(registryAddress: Hex, campaignId: Hex): Promise<Result<CampaignChainState>>;
}

const defaultReader: RegistryReader = {
  readCampaignTerms: (a, c) => readCampaignTerms(a, c),
  readCampaignChainState: (a, c) => readCampaignChainState(a, c),
};

let engine: SettlementEngine | null | undefined;
let reader: RegistryReader | null | undefined;
let executionDeps: ((batch: SettlementBatch) => Promise<ExecuteDeps>) | null = null;
let registryForEngine: (() => Hex | null) | null = null;

export function registerSettlementEngine(e: SettlementEngine | null): void {
  engine = e;
}

export function registerRegistryReader(r: RegistryReader | null): void {
  reader = r;
}

/** Owner of the settler wallet calls this at boot (Request for lead / Agent 2). */
export function registerSettlementExecution(deps: ((batch: SettlementBatch) => Promise<ExecuteDeps>) | null): void {
  executionDeps = deps;
  engine = undefined; // rebuild with the new deps
}

/** Registry address the default engine reads terms from (defaults to env). */
export function setEngineRegistryAddress(f: (() => Hex | null) | null): void {
  registryForEngine = f;
  engine = undefined;
}

function envRegistry(): Hex | null {
  const a = (process.env.NEXT_PUBLIC_REGISTRY_ADDRESS ?? process.env.OPENPALM_REGISTRY_ADDRESS ?? '').trim().toLowerCase().replace(/^0x/, '');
  return /^[0-9a-f]{64}$/.test(a) ? a : null;
}

export async function getSettlementEngine(): Promise<SettlementEngine | null> {
  if (engine !== undefined) return engine;
  const rd = await getRegistryReader();
  const registry = (registryForEngine ?? envRegistry)();
  if (!rd || !registry) return (engine = null);
  const exec = executionDeps;
  const e = createSettlementEngine({
    async loadCampaign(campaignId) {
      const [t, s] = await Promise.all([rd.readCampaignTerms(registry, campaignId), rd.readCampaignChainState(registry, campaignId)]);
      if (!t.ok) return t;
      if (!s.ok) return s;
      return { ok: true, value: { terms: t.value, settled: { funding: s.value.settledFunding, allocation: s.value.settledAllocation } } };
    },
    async executionDeps(batch) {
      if (!exec) throw new Error('settlement execution is not wired on this server');
      return exec(batch);
    },
  });
  engine = { planBatches: e.planBatches, executeBatch: e.executeBatch, canExecute: exec !== null };
  return engine;
}

export async function getRegistryReader(): Promise<RegistryReader | null> {
  if (reader !== undefined) return reader;
  return (reader = defaultReader);
}

/** Tests: forget cached lookups. */
export function resetSeams(): void {
  engine = undefined;
  reader = undefined;
  executionDeps = null;
  registryForEngine = null;
}
