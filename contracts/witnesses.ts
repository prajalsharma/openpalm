// OpenPalm — witness implementations for CampaignEscrow.
//
// Private state lives only on the user's device (Midnight private-state
// provider / browser storage). It is never sent to the OpenPalm backend, the
// AI service, or the chain. Each witness returns [unchangedState, value].

import type { WitnessContext } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import type { Ledger } from './managed/CampaignEscrow/contract/index.js';

export type Hex = string;

/**
 * Everything one device may know about one campaign. A contributor only fills
 * `refundSecrets`; a reviewer only `reviewerSecretKey`; and so on. Unused
 * roles hold 32 zero bytes, which never matches any stored key.
 */
export type CampaignPrivateState = {
  organizerSecretKey: Uint8Array;
  adminSecretKey: Uint8Array;
  reviewerSecretKey: Uint8Array;
  beneficiarySecretKey: Uint8Array;
  /** coin nonce (hex) → refund secret. */
  refundSecrets: Record<Hex, Uint8Array>;
};

const ZERO = new Uint8Array(32);

export const emptyPrivateState = (): CampaignPrivateState => ({
  organizerSecretKey: ZERO,
  adminSecretKey: ZERO,
  reviewerSecretKey: ZERO,
  beneficiarySecretKey: ZERO,
  refundSecrets: {},
});

export const createPrivateState = (p: Partial<CampaignPrivateState> = {}): CampaignPrivateState => ({
  ...emptyPrivateState(),
  ...p,
  refundSecrets: { ...(p.refundSecrets ?? {}) },
});

// No Buffer: this module is also bundled for the browser.
export const toHex = (b: Uint8Array): Hex => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

type Ctx = WitnessContext<Ledger, CampaignPrivateState>;

export const witnesses = {
  organizerSecretKey: ({ privateState }: Ctx): [CampaignPrivateState, Uint8Array] => [
    privateState,
    privateState.organizerSecretKey,
  ],
  adminSecretKey: ({ privateState }: Ctx): [CampaignPrivateState, Uint8Array] => [
    privateState,
    privateState.adminSecretKey,
  ],
  reviewerSecretKey: ({ privateState }: Ctx): [CampaignPrivateState, Uint8Array] => [
    privateState,
    privateState.reviewerSecretKey,
  ],
  beneficiarySecretKey: ({ privateState }: Ctx): [CampaignPrivateState, Uint8Array] => [
    privateState,
    privateState.beneficiarySecretKey,
  ],
  // Unknown coin → zero secret, which fails the on-chain commitment check.
  refundSecret: ({ privateState }: Ctx, coinKey: Uint8Array): [CampaignPrivateState, Uint8Array] => [
    privateState,
    privateState.refundSecrets[toHex(coinKey)] ?? ZERO,
  ],
};
