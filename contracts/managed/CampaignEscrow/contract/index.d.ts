import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export enum CampaignStatus { FUNDING = 0,
                             FUNDED = 1,
                             FAILED_REFUNDABLE = 2,
                             IN_PROGRESS = 3,
                             COMPLETED = 4,
                             CANCELLED = 5
}

export enum MilestoneStatus { LOCKED = 0,
                              EVIDENCE_SUBMITTED = 1,
                              APPROVED = 2,
                              REJECTED = 3,
                              RELEASED = 4
}

export type Vote = { milestone: bigint;
                     round: bigint;
                     slot: bigint;
                     approve: boolean
                   };

export type Witnesses<PS> = {
  organizerSecretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  adminSecretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  reviewerSecretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  beneficiarySecretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  refundSecret(context: __compactRuntime.WitnessContext<Ledger, PS>,
               coinKey_0: Uint8Array): [PS, Uint8Array];
}

export type ImpureCircuits<PS> = {
  submitContribution(context: __compactRuntime.CircuitContext<PS>,
                     coin_0: { nonce: Uint8Array,
                               color: Uint8Array,
                               value: bigint
                             },
                     milestoneId_0: bigint,
                     refundCommit_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  finalizeFunding(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submitMilestoneEvidence(context: __compactRuntime.CircuitContext<PS>,
                          milestoneId_0: bigint,
                          sha256_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  approveMilestone(context: __compactRuntime.CircuitContext<PS>,
                   milestoneId_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  rejectMilestone(context: __compactRuntime.CircuitContext<PS>,
                  milestoneId_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  claimMilestoneCoin(context: __compactRuntime.CircuitContext<PS>,
                     coinKey_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  refundContribution(context: __compactRuntime.CircuitContext<PS>,
                     coinKey_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  completeCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancelCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  expireCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  submitContribution(context: __compactRuntime.CircuitContext<PS>,
                     coin_0: { nonce: Uint8Array,
                               color: Uint8Array,
                               value: bigint
                             },
                     milestoneId_0: bigint,
                     refundCommit_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  finalizeFunding(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submitMilestoneEvidence(context: __compactRuntime.CircuitContext<PS>,
                          milestoneId_0: bigint,
                          sha256_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  approveMilestone(context: __compactRuntime.CircuitContext<PS>,
                   milestoneId_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  rejectMilestone(context: __compactRuntime.CircuitContext<PS>,
                  milestoneId_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  claimMilestoneCoin(context: __compactRuntime.CircuitContext<PS>,
                     coinKey_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  refundContribution(context: __compactRuntime.CircuitContext<PS>,
                     coinKey_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  completeCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancelCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  expireCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
  roleKey(role_0: Uint8Array, id_0: Uint8Array, sk_0: Uint8Array): Uint8Array;
  refundKey(coinKey_0: Uint8Array, secret_0: Uint8Array): Uint8Array;
  voteKey(milestone_0: bigint, round_0: bigint, slot_0: bigint): Uint8Array;
}

export type Circuits<PS> = {
  roleKey(context: __compactRuntime.CircuitContext<PS>,
          role_0: Uint8Array,
          id_0: Uint8Array,
          sk_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  refundKey(context: __compactRuntime.CircuitContext<PS>,
            coinKey_0: Uint8Array,
            secret_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  voteKey(context: __compactRuntime.CircuitContext<PS>,
          milestone_0: bigint,
          round_0: bigint,
          slot_0: bigint): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  submitContribution(context: __compactRuntime.CircuitContext<PS>,
                     coin_0: { nonce: Uint8Array,
                               color: Uint8Array,
                               value: bigint
                             },
                     milestoneId_0: bigint,
                     refundCommit_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  finalizeFunding(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submitMilestoneEvidence(context: __compactRuntime.CircuitContext<PS>,
                          milestoneId_0: bigint,
                          sha256_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  approveMilestone(context: __compactRuntime.CircuitContext<PS>,
                   milestoneId_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  rejectMilestone(context: __compactRuntime.CircuitContext<PS>,
                  milestoneId_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  claimMilestoneCoin(context: __compactRuntime.CircuitContext<PS>,
                     coinKey_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  refundContribution(context: __compactRuntime.CircuitContext<PS>,
                     coinKey_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  completeCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancelCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  expireCampaign(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type Ledger = {
  readonly campaignId: Uint8Array;
  readonly metadataCommitment: Uint8Array;
  readonly tokenColor: Uint8Array;
  readonly fundingTarget: bigint;
  readonly deadline: bigint;
  readonly reviewDeadline: bigint;
  readonly organizer: Uint8Array;
  readonly platformAdmin: Uint8Array;
  readonly reviewers: Uint8Array[];
  milestoneAllocation: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): bigint;
    [Symbol.iterator](): Iterator<[bigint, bigint]>
  };
  milestoneBeneficiary: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): Uint8Array;
    [Symbol.iterator](): Iterator<[bigint, Uint8Array]>
  };
  readonly status: CampaignStatus;
  readonly totalRaised: bigint;
  readonly releasedTotal: bigint;
  readonly refundedTotal: bigint;
  readonly contributionCount: bigint;
  milestoneRaised: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): bigint;
    [Symbol.iterator](): Iterator<[bigint, bigint]>
  };
  milestoneStatus: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): MilestoneStatus;
    [Symbol.iterator](): Iterator<[bigint, MilestoneStatus]>
  };
  milestoneOpenCoins: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): bigint;
    [Symbol.iterator](): Iterator<[bigint, bigint]>
  };
  evidenceHash: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): Uint8Array;
    [Symbol.iterator](): Iterator<[bigint, Uint8Array]>
  };
  evidenceRound: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): bigint;
    [Symbol.iterator](): Iterator<[bigint, bigint]>
  };
  approvalCount: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): bigint;
    [Symbol.iterator](): Iterator<[bigint, bigint]>
  };
  rejectionCount: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): bigint;
    [Symbol.iterator](): Iterator<[bigint, bigint]>
  };
  votes: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Vote;
    [Symbol.iterator](): Iterator<[Uint8Array, Vote]>
  };
  pot: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): { nonce: Uint8Array,
                                 color: Uint8Array,
                                 value: bigint,
                                 mt_index: bigint
                               };
    [Symbol.iterator](): Iterator<[Uint8Array, { nonce: Uint8Array, color: Uint8Array, value: bigint, mt_index: bigint }]>
  };
  coinMilestone: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  refundCommitment: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  spentCoins: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<[Uint8Array, boolean]>
  };
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               id_0: Uint8Array,
               metaCommitment_0: Uint8Array,
               acceptedColor_0: Uint8Array,
               target_0: bigint,
               deadlineSecs_0: bigint,
               reviewDeadlineSecs_0: bigint,
               allocations_0: bigint[],
               organizerKey_0: Uint8Array,
               adminKey_0: Uint8Array,
               reviewerKeys_0: Uint8Array[],
               beneficiaryKeys_0: Uint8Array[]): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
