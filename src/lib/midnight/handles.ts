// midnight-js 5 passes transactions and contract states as era-tagged handles
// (LedgerTransaction / SerializedContractState). OpenPalm only authors Ledger 9
// transactions; these helpers move between handles and ledger-v9 objects.
// Pattern: midnight-examples private-tip-jar (wallet.ts unboundFromHandle, providers.ts ledgerState).
import {
  ContractState as LedgerContractState,
  Transaction,
  type FinalizedTransaction,
  type PreBinding,
  type Proof,
  type SignatureEnabled,
  type UnprovenTransaction,
} from '@midnight-ntwrk/midnight-js-protocol/v9';
import { ContractState as RuntimeContractState } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { LedgerTransaction, type ContractStateRead, type FinalizedTx, type UnboundTx, type UnprovenTx } from '@midnight-ntwrk/midnight-js-types';

export type UnboundTransaction = Transaction<SignatureEnabled, Proof, PreBinding>;

const v9 = (h: { era: string }) => {
  if (h.era !== 'v9') throw new Error(`expected a ledger 9 transaction, got ${h.era}`);
};

export const unprovenFromHandle = (h: UnprovenTx): UnprovenTransaction => {
  v9(h);
  return Transaction.deserialize('signature', 'pre-proof', 'pre-binding', h.serialize());
};
export const unboundFromHandle = (h: UnboundTx): UnboundTransaction => {
  v9(h);
  return Transaction.deserialize('signature', 'proof', 'pre-binding', h.serialize());
};
export const finalizedFromHandle = (h: FinalizedTx): FinalizedTransaction => {
  v9(h);
  return Transaction.deserialize('signature', 'proof', 'binding', h.serialize());
};

export const unprovenHandle = (tx: UnprovenTransaction): UnprovenTx => LedgerTransaction.seal('v9', 'Unproven', tx) as UnprovenTx;
export const unboundHandle = (tx: UnboundTransaction): UnboundTx => LedgerTransaction.seal('v9', 'Unbound', tx) as UnboundTx;
export const finalizedHandle = (tx: FinalizedTransaction): FinalizedTx => LedgerTransaction.seal('v9', 'Finalized', tx) as FinalizedTx;

/** The contract's public state for the compiled `ledger()` (Ledger 9 only). */
export function runtimeState(read: ContractStateRead | null) {
  if (read === null) throw new Error('contract state not found');
  if (read.contractState.era !== 'v9') throw new Error(`expected a ledger 9 contract state, got ${read.contractState.era}`);
  return read.contractState.deserialize({ v9: RuntimeContractState });
}

/** The ledger-level ContractState (for ContractCallPrototype / operation lookups). */
export function ledgerContractState(read: ContractStateRead | null): LedgerContractState {
  if (read === null) throw new Error('contract state not found');
  if (read.contractState.era !== 'v9') throw new Error(`expected a ledger 9 contract state, got ${read.contractState.era}`);
  return LedgerContractState.deserialize(read.contractState.serialize());
}
