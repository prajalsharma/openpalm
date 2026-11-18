// Node-only compiled-contract handles with absolute ZK asset paths (as in the
// tip-jar's contract/index.ts).
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { Contract as EscrowContract } from '../../../../contracts/managed/CampaignEscrow/contract/index.js';
import { Contract as TokenContract } from '../../../../contracts/managed/MockShieldedUSD/contract/index.js';
import { witnesses } from '../../../../contracts/witnesses';
import { ESCROW_ZK_DIR, TOKEN_ZK_DIR } from './session';

export const NodeCompiledEscrow = CompiledContract.make('CampaignEscrow', EscrowContract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(ESCROW_ZK_DIR),
);

export const NodeCompiledToken = CompiledContract.make('MockShieldedUSD', TokenContract).pipe(
  CompiledContract.withVacantWitnesses,
  CompiledContract.withCompiledFileAssets(TOKEN_ZK_DIR),
);
