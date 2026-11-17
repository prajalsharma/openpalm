// OpenPalmRegistry compiled-contract handles + pure helpers (Agent 2).
// Node and server code import from here; nothing in this file does I/O.
import path from 'node:path';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/compact-js';
import { rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/ledger';
import {
  Contract as RegistryContract,
  ledger as registryLedger,
  pureCircuits as registryPure,
  type Ledger as RegistryLedger,
} from '../../../../contracts/managed/OpenPalmRegistry/contract/index.js';
import {
  createRegistryPrivateState,
  registryWitnesses,
  type RegistryPrivateState,
} from '../../../../contracts/registry-witnesses';
import type { Hex } from '@/lib/chain/types';
import { fromHex, normalizeHex, pad32, toHex } from '../encoding';

export { RegistryContract, registryLedger, registryPure, createRegistryPrivateState };
export type { RegistryLedger, RegistryPrivateState };

/** Private-state id used for every OpenPalmRegistry call. */
export const REGISTRY_PRIVATE_STATE_ID = 'openpalmRegistry';
export const REGISTRY_ZK_DIR = path.resolve(process.cwd(), 'contracts', 'managed', 'OpenPalmRegistry');

/** Publication is attestation subject 3; milestones are 0..2. */
export const PUBLICATION_SUBJECT = 3;
/** Contract ceiling on the settlement fee. */
export const MAX_FEE_BPS = 500n;

export type RegistryCircuit = keyof RegistryContract['provableCircuits'] & string;

export const NodeCompiledRegistry = CompiledContract.make('OpenPalmRegistry', RegistryContract).pipe(
  CompiledContract.withWitnesses(registryWitnesses),
  CompiledContract.withCompiledFileAssets(REGISTRY_ZK_DIR),
);

/** campaignDomain(id) = persistentHash([pad32("openpalm:alloc"), id]), as the contract computes it. */
export function campaignDomainOf(campaignId: Hex): Uint8Array {
  return registryPure.campaignDomain(fromHex(campaignId));
}

/**
 * The campaign's allocation token colour, known before anything is minted:
 * tokenType(campaignDomain(id), registry) on chain ⇔ rawTokenType off chain.
 */
export function allocationColorFor(registryAddress: Hex, campaignId: Hex): Hex {
  return normalizeHex(rawTokenType(campaignDomainOf(campaignId), normalizeHex(registryAddress)));
}

/** Role key the registry stores for (role, campaign, secret). Same derivation as CampaignEscrow. */
export function registryRoleKey(role: 'organizer' | 'admin' | 'reviewer', scope: Hex, secret: Uint8Array): Hex {
  return toHex(registryPure.roleKey(pad32(`openpalm:${role}`), fromHex(scope), secret));
}

export const subjectKeyOf = (campaignId: Hex, subject: number): Uint8Array =>
  registryPure.subjectKey(fromHex(campaignId), BigInt(subject));

/** Fee the contract accepts at withdraw: floor(value · bps / 10000). */
export const feeFor = (vaultValue: bigint, feeBps: bigint): bigint => (vaultValue * feeBps) / 10_000n;
