// FROZEN SHARED INTERFACE — owned by the lead (Agent 0).
// Change only via the lead; every agent codes against this file.
//
// The ONLY way UI code touches Midnight. Pages and components must not import
// generated Compact bindings, midnight-js, ledger or wallet packages directly.
// Implementation: src/lib/chain/** + src/lib/midnight/** (Agent 1).

import type { CampaignTerms, DecodedOffer, OfferStatus, PledgeReceipt } from '@/types/offers';

export type Hex = string; // lowercase, no 0x prefix
export type NetworkId = 'undeployed' | 'preview' | 'preprod';

export type CampaignStatusName =
  | 'FUNDING'
  | 'FUNDED'
  | 'FAILED_REFUNDABLE'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type MilestoneStatusName = 'LOCKED' | 'EVIDENCE_SUBMITTED' | 'APPROVED' | 'REJECTED' | 'RELEASED';

export type CircuitName =
  | 'deploy'
  | 'mint'
  | 'submitContribution'
  | 'finalizeFunding'
  | 'submitMilestoneEvidence'
  | 'approveMilestone'
  | 'rejectMilestone'
  | 'claimMilestoneCoin'
  | 'refundContribution'
  | 'completeCampaign'
  | 'cancelCampaign'
  | 'expireCampaign'
  // OpenPalmRegistry (offer-file architecture)
  | 'registerCampaign'
  | 'settle'
  | 'cancel'
  | 'withdraw'
  | 'withdrawFees'
  | 'suspend'
  | 'resume'
  | 'expire'
  | 'submitEvidence'
  | 'attest';

export type Role = 'organizer' | 'admin' | 'reviewer' | 'beneficiary';

// ───────── Results and errors ─────────

export type ChainErrorCode =
  | 'WALLET_NOT_FOUND' // no Midnight wallet injected
  | 'WALLET_REJECTED' // user declined in the wallet
  | 'WALLET_LOCKED' // wallet is locked
  | 'WALLET_TIMEOUT' // wallet did not answer connect()
  | 'UNSUPPORTED_WALLET' // wallet speaks an unsupported DApp Connector API version
  | 'NOT_CONNECTED'
  | 'WRONG_NETWORK'
  | 'INSUFFICIENT_FUNDS' // not enough tUSD or DUST
  | 'CONTRACT_REJECTED' // a Compact assert failed; message = the assert text
  | 'MISSING_SECRET' // the local key/refund secret needed is not on this device
  | 'PROOF_SERVER_UNAVAILABLE'
  | 'INDEXER_UNAVAILABLE'
  | 'NOT_FOUND' // no contract at that address
  | 'TIMEOUT'
  | 'UNKNOWN';

export interface ChainError {
  code: ChainErrorCode;
  /** Plain, short, user-facing sentence. */
  message: string;
  /** Raw detail for logs. Must never contain secrets. */
  detail?: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ChainError };

/** Returned only once the transaction is FINALIZED on chain. Never fabricated. */
export interface TxRef {
  txId: Hex;
  txHash: Hex;
  blockHeight: number | null;
  circuit: CircuitName;
  contractAddress: Hex;
  network: NetworkId;
  finalizedAt: string; // ISO time observed by the client
}

/** Progress callback so the UI can show proving / submitting / waiting. */
export type TxStage = 'building' | 'proving' | 'awaiting-signature' | 'submitting' | 'confirming' | 'finalized';
export type OnStage = (stage: TxStage) => void;

// ───────── Wallet ─────────

export interface WalletSession {
  network: NetworkId;
  walletName: string;
  /** Key under window.midnight (see lib/chain/discovery). */
  walletId?: string;
  /** https: or data:image/ URL, safe for <img src>. */
  walletIcon?: string | null;
  /** Bech32m unshielded address, for display only. */
  unshieldedAddress?: string | null;
  /** Bech32m shielded address, for display only. */
  shieldedAddress: string;
  coinPublicKey: Hex;
  /** Spendable tUSD (base units). */
  tusdBalance: bigint;
  /** True when DUST is available to pay fees. */
  canPayFees: boolean;
}

// ───────── Public on-chain state (decoded from the indexer) ─────────

export interface MilestoneOnChain {
  index: 0 | 1 | 2;
  allocation: bigint;
  raised: bigint;
  status: MilestoneStatusName;
  openCoins: number;
  evidenceHash: Hex | null;
  evidenceRound: number;
  approvals: number;
  rejections: number;
  beneficiaryKey: Hex;
}

export interface VoteOnChain {
  milestone: number;
  round: number;
  slot: 0 | 1 | 2;
  approve: boolean;
}

/** One escrowed coin. Its value is public by design. No owner field exists. */
export interface EscrowCoin {
  nonce: Hex;
  value: bigint;
  milestone: number;
  mtIndex: bigint;
}

export interface SpentCoin {
  nonce: Hex;
  outcome: 'released' | 'refunded';
}

export interface CampaignOnChainState {
  address: Hex;
  network: NetworkId;
  campaignId: Hex;
  metadataCommitment: Hex;
  tokenColor: Hex;
  fundingTarget: bigint;
  deadline: number; // unix seconds
  reviewDeadline: number; // unix seconds
  organizerKey: Hex;
  adminKey: Hex;
  reviewerKeys: [Hex, Hex, Hex];
  status: CampaignStatusName;
  totalRaised: bigint;
  releasedTotal: bigint;
  refundedTotal: bigint;
  contributionCount: number;
  milestones: [MilestoneOnChain, MilestoneOnChain, MilestoneOnChain];
  votes: VoteOnChain[];
  pot: EscrowCoin[];
  spent: SpentCoin[];
  /** Block height of the state that was read. */
  observedAtBlock: number | null;
}

// ───────── Local-only records (device storage, never sent anywhere) ─────────

/** Private contribution receipt. Contains the refund secret: NEVER send to a server or LLM. */
export interface ContributionReceipt {
  contractAddress: Hex;
  network: NetworkId;
  campaignSlug: string;
  milestone: number;
  value: bigint;
  coinNonce: Hex;
  refundSecret: Hex;
  txId: Hex;
  createdAt: string;
}

/** A role identity for one campaign. `publicKey` (= roleKey commitment) is safe to share; `secret` is not. */
export interface RoleIdentity {
  campaignId: Hex;
  role: Role;
  secret: Hex;
  publicKey: Hex;
}

// ───────── Operations ─────────

export interface DeployCampaignParams {
  campaignId: Hex; // 32 random bytes, assigned by the backend at application time
  metadataCommitment: Hex; // sha256 of the canonical campaign JSON
  /** Must equal the network's configured tUSD colour; the server verifies this on chain before `live`. */
  tokenColor: Hex;
  fundingTarget: bigint;
  /** Unix seconds. After it, anyone may call expireCampaign (→ CANCELLED: approved coins claimable, the rest refundable). */
  reviewDeadline: number;
  deadline: number; // unix seconds
  allocations: [bigint, bigint, bigint]; // must sum to fundingTarget
  organizerKey: Hex;
  adminKey: Hex;
  reviewerKeys: [Hex, Hex, Hex];
  beneficiaryKeys: [Hex, Hex, Hex];
}

export interface ChainAdapter {
  readonly network: NetworkId;

  // Wallet
  isWalletAvailable(): boolean;
  /** Connect a specific wallet (id from listWallets()), or the first supported one. */
  connect(walletId?: string): Promise<Result<WalletSession>>;
  disconnect(): Promise<void>;
  getSession(): WalletSession | null;
  refreshSession(): Promise<Result<WalletSession>>;

  // Role identities (per campaign, stored on this device)
  getOrCreateRoleIdentity(campaignId: Hex, role: Role): Promise<RoleIdentity>;
  getRoleIdentity(campaignId: Hex, role: Role): Promise<RoleIdentity | null>;
  /** JSON backup of all local secrets + receipts, for the user to download. */
  exportLocalVault(): Promise<string>;
  importLocalVault(json: string): Promise<Result<{ identities: number; receipts: number }>>;

  // Reads (no wallet needed)
  getCampaignState(address: Hex): Promise<Result<CampaignOnChainState>>;
  tokenColor(): Hex;

  // Test token
  mintTestTokens(amount: bigint, onStage?: OnStage): Promise<Result<TxRef>>;

  // Lifecycle (each resolves only after finalization)
  deployCampaign(params: DeployCampaignParams, onStage?: OnStage): Promise<Result<{ address: Hex; tx: TxRef }>>;
  contribute(
    args: { address: Hex; campaignSlug: string; milestone: 0 | 1 | 2; amount: bigint },
    onStage?: OnStage,
  ): Promise<Result<{ tx: TxRef; receipt: ContributionReceipt }>>;
  finalizeFunding(address: Hex, onStage?: OnStage): Promise<Result<TxRef>>;
  submitEvidence(args: { address: Hex; milestone: 0 | 1 | 2; sha256: Hex }, onStage?: OnStage): Promise<Result<TxRef>>;
  approveMilestone(args: { address: Hex; milestone: 0 | 1 | 2 }, onStage?: OnStage): Promise<Result<TxRef>>;
  rejectMilestone(args: { address: Hex; milestone: 0 | 1 | 2 }, onStage?: OnStage): Promise<Result<TxRef>>;
  claimMilestoneCoin(args: { address: Hex; coinNonce: Hex }, onStage?: OnStage): Promise<Result<TxRef>>;
  refundContribution(args: { address: Hex; coinNonce: Hex }, onStage?: OnStage): Promise<Result<TxRef>>;
  completeCampaign(address: Hex, onStage?: OnStage): Promise<Result<TxRef>>;
  cancelCampaign(address: Hex, onStage?: OnStage): Promise<Result<TxRef>>;
  /** Anyone, after reviewDeadline: unlocks funds when reviewers/organizer/admin go silent. */
  expireCampaign(address: Hex, onStage?: OnStage): Promise<Result<TxRef>>;

  // Receipts (device only)
  listReceipts(): Promise<ContributionReceipt[]>;

  // Offer-file pledges (OpenPalm 2.0). Givers pay no DUST: offers are built with payFees:false.
  buildPledgeOffer(
    args: { terms: CampaignTerms; giveAmount: bigint; wantAmount: bigint; campaignSlug?: string },
    onStage?: OnStage,
  ): Promise<Result<{ bech32: string; decoded: DecodedOffer; receipt: PledgeReceipt }>>;
  publishOffer(bech32: string): Promise<Result<{ offerId: Hex; status: OfferStatus; statusReason: string | null }>>;
  listPledgeReceipts(): Promise<PledgeReceipt[]>;
  readOfferStatus(offerId: Hex): Promise<Result<OfferStatusView>>;
  /** Spends the whole balance of that colour to self, which kills every offer backed by it. Giver pays DUST for this one tx. */
  cancelByRespend(nullifier: Hex, onStage?: OnStage): Promise<Result<{ txId: Hex; respentAmount: bigint; color: Hex }>>;
  /** Return allocation tokens for the payment while the campaign is not locked. */
  cancelAllocation(args: { terms: CampaignTerms; alloc: bigint }, onStage?: OnStage): Promise<Result<TxRef>>;
}

/** What GET /v1/offers/[id] says about one offer (fields beyond these are passed through in `raw`). */
export interface OfferStatusView {
  offerId: Hex;
  status: OfferStatus;
  statusReason: string | null;
  campaignId: Hex | null;
  raw: unknown;
}
