// OpenPalm — witness implementations for OpenPalmRegistry.
//
// Private state lives only on the caller's device (Midnight private-state
// provider / browser storage / a settler process's memory). It is never sent
// to the OpenPalm backend, the AI service, or the chain. Each witness returns
// [unchangedState, value].

import type { WitnessContext } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import type { Ledger } from './managed/OpenPalmRegistry/contract/index.js';

/**
 * Everything one device may know about the registry. An organizer only fills
 * `organizerSecretKey`; a reviewer only `reviewerSecretKey`; the platform (or a
 * campaign admin) only `adminSecretKey`. Unused roles hold 32 zero bytes, which
 * never matches any stored key (the contract refuses keys derived from zero).
 */
export type RegistryPrivateState = {
  organizerSecretKey: Uint8Array;
  adminSecretKey: Uint8Array;
  reviewerSecretKey: Uint8Array;
};

const ZERO = new Uint8Array(32);

export const emptyRegistryPrivateState = (): RegistryPrivateState => ({
  organizerSecretKey: ZERO,
  adminSecretKey: ZERO,
  reviewerSecretKey: ZERO,
});

export const createRegistryPrivateState = (p: Partial<RegistryPrivateState> = {}): RegistryPrivateState => ({
  ...emptyRegistryPrivateState(),
  ...p,
});

type Ctx = WitnessContext<Ledger, RegistryPrivateState>;

export const registryWitnesses = {
  organizerSecretKey: ({ privateState }: Ctx): [RegistryPrivateState, Uint8Array] => [
    privateState,
    privateState.organizerSecretKey,
  ],
  adminSecretKey: ({ privateState }: Ctx): [RegistryPrivateState, Uint8Array] => [
    privateState,
    privateState.adminSecretKey,
  ],
  reviewerSecretKey: ({ privateState }: Ctx): [RegistryPrivateState, Uint8Array] => [
    privateState,
    privateState.reviewerSecretKey,
  ],
};
