// Compiled-contract handles, browser-safe (no node:path). The ZK asset path
// is only a label here: midnight-js takes keys and zkir from the
// ZKConfigProvider (FetchZkConfigProvider in the browser, serving
// public/zk/<Contract>/ which scripts/copy-zk.mjs fills; NodeZkConfigProvider
// in node scripts).
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import {
  Contract as EscrowContract,
  ledger as escrowLedger,
  pureCircuits as escrowPure,
  type Ledger as EscrowLedger,
} from '../../../contracts/managed/CampaignEscrow/contract/index.js';
import {
  Contract as TokenContract,
  ledger as tokenLedger,
  type Ledger as TokenLedger,
} from '../../../contracts/managed/MockShieldedUSD/contract/index.js';
import { createPrivateState, witnesses, type CampaignPrivateState } from '../../../contracts/witnesses';

export { EscrowContract, escrowLedger, escrowPure, TokenContract, tokenLedger, createPrivateState };
export type { EscrowLedger, TokenLedger, CampaignPrivateState };

export const ESCROW_ZK_PATH = 'zk/CampaignEscrow';
export const TOKEN_ZK_PATH = 'zk/MockShieldedUSD';

/** Private-state id used for every CampaignEscrow call. */
export const ESCROW_PRIVATE_STATE_ID = 'openpalmEscrow';

export type EscrowCircuit = keyof EscrowContract['provableCircuits'] & string;
export type TokenCircuit = keyof TokenContract['provableCircuits'] & string;

export const CompiledEscrow = CompiledContract.make('CampaignEscrow', EscrowContract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(ESCROW_ZK_PATH),
);

export const CompiledToken = CompiledContract.make('MockShieldedUSD', TokenContract).pipe(
  CompiledContract.withVacantWitnesses,
  CompiledContract.withCompiledFileAssets(TOKEN_ZK_PATH),
);

// ── OpenPalmRegistry (Agent 2's contract), browser handle ──
import { Contract as RegistryContractB } from '../../../contracts/managed/OpenPalmRegistry/contract/index.js';
import { createRegistryPrivateState as createRegistryPrivateStateB, registryWitnesses as registryWitnessesB } from '../../../contracts/registry-witnesses';

export const REGISTRY_ZK_PATH = 'zk/OpenPalmRegistry';
export const REGISTRY_PRIVATE_STATE_ID_B = 'openpalmRegistry';
export { createRegistryPrivateStateB };
export const CompiledRegistry = CompiledContract.make('OpenPalmRegistry', RegistryContractB).pipe(
  CompiledContract.withWitnesses(registryWitnessesB as never),
  CompiledContract.withCompiledFileAssets(REGISTRY_ZK_PATH),
);
