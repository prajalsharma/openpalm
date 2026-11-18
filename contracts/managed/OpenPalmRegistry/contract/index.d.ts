import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export enum CampaignStatus { OPEN = 0, LOCKED = 1, EXPIRED = 2 }

export enum AttestStatus { NONE = 0, PENDING = 1, APPROVED = 2, REJECTED = 3 }

export type Vote = { subject: bigint;
                     round: bigint;
                     slot: bigint;
                     approve: boolean
                   };

export type Witnesses<PS> = {
  organizerSecretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  adminSecretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  reviewerSecretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
}

export type ImpureCircuits<PS> = {
  registerCampaign(context: __compactRuntime.CircuitContext<PS>,
                   id_0: Uint8Array,
                   metaCommitment_0: Uint8Array,
                   fundingTokenColor_0: Uint8Array,
                   pNum_0: bigint,
                   pDen_0: bigint,
                   target_0: bigint,
                   maxAlloc_0: bigint,
                   minPledgeUnits_0: bigint,
                   maxPledgeUnits_0: bigint,
                   selfServe_0: bigint,
                   deadlineSecs_0: bigint,
                   orgKey_0: Uint8Array,
                   adminKey_0: Uint8Array,
                   revKeys_0: Uint8Array[],
                   requirePublication_0: boolean,
                   fee_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  settle(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         totalAlloc_0: bigint,
         totalPay_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancel(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         alloc_0: bigint,
         pay_0: bigint,
         recipient_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           id_0: Uint8Array,
           recipient_0: Uint8Array,
           fee_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdrawFees(context: __compactRuntime.CircuitContext<PS>,
               color_0: Uint8Array,
               recipient_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  suspend(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  resume(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  expire(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submitEvidence(context: __compactRuntime.CircuitContext<PS>,
                 id_0: Uint8Array,
                 subject_0: bigint,
                 sha256_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  attest(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         subject_0: bigint,
         approve_0: boolean): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  registerCampaign(context: __compactRuntime.CircuitContext<PS>,
                   id_0: Uint8Array,
                   metaCommitment_0: Uint8Array,
                   fundingTokenColor_0: Uint8Array,
                   pNum_0: bigint,
                   pDen_0: bigint,
                   target_0: bigint,
                   maxAlloc_0: bigint,
                   minPledgeUnits_0: bigint,
                   maxPledgeUnits_0: bigint,
                   selfServe_0: bigint,
                   deadlineSecs_0: bigint,
                   orgKey_0: Uint8Array,
                   adminKey_0: Uint8Array,
                   revKeys_0: Uint8Array[],
                   requirePublication_0: boolean,
                   fee_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  settle(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         totalAlloc_0: bigint,
         totalPay_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancel(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         alloc_0: bigint,
         pay_0: bigint,
         recipient_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           id_0: Uint8Array,
           recipient_0: Uint8Array,
           fee_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdrawFees(context: __compactRuntime.CircuitContext<PS>,
               color_0: Uint8Array,
               recipient_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  suspend(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  resume(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  expire(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submitEvidence(context: __compactRuntime.CircuitContext<PS>,
                 id_0: Uint8Array,
                 subject_0: bigint,
                 sha256_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  attest(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         subject_0: bigint,
         approve_0: boolean): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
  roleKey(role_0: Uint8Array, id_0: Uint8Array, sk_0: Uint8Array): Uint8Array;
  campaignDomain(id_0: Uint8Array): Uint8Array;
  subjectKey(id_0: Uint8Array, subject_0: bigint): Uint8Array;
  voteKey(id_0: Uint8Array, subject_0: bigint, round_0: bigint, slot_0: bigint): Uint8Array;
  publicationSubject(): bigint;
}

export type Circuits<PS> = {
  roleKey(context: __compactRuntime.CircuitContext<PS>,
          role_0: Uint8Array,
          id_0: Uint8Array,
          sk_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  campaignDomain(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  subjectKey(context: __compactRuntime.CircuitContext<PS>,
             id_0: Uint8Array,
             subject_0: bigint): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  voteKey(context: __compactRuntime.CircuitContext<PS>,
          id_0: Uint8Array,
          subject_0: bigint,
          round_0: bigint,
          slot_0: bigint): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  publicationSubject(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, bigint>>;
  registerCampaign(context: __compactRuntime.CircuitContext<PS>,
                   id_0: Uint8Array,
                   metaCommitment_0: Uint8Array,
                   fundingTokenColor_0: Uint8Array,
                   pNum_0: bigint,
                   pDen_0: bigint,
                   target_0: bigint,
                   maxAlloc_0: bigint,
                   minPledgeUnits_0: bigint,
                   maxPledgeUnits_0: bigint,
                   selfServe_0: bigint,
                   deadlineSecs_0: bigint,
                   orgKey_0: Uint8Array,
                   adminKey_0: Uint8Array,
                   revKeys_0: Uint8Array[],
                   requirePublication_0: boolean,
                   fee_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  settle(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         totalAlloc_0: bigint,
         totalPay_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancel(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         alloc_0: bigint,
         pay_0: bigint,
         recipient_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           id_0: Uint8Array,
           recipient_0: Uint8Array,
           fee_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdrawFees(context: __compactRuntime.CircuitContext<PS>,
               color_0: Uint8Array,
               recipient_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  suspend(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  resume(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  expire(context: __compactRuntime.CircuitContext<PS>, id_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submitEvidence(context: __compactRuntime.CircuitContext<PS>,
                 id_0: Uint8Array,
                 subject_0: bigint,
                 sha256_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  attest(context: __compactRuntime.CircuitContext<PS>,
         id_0: Uint8Array,
         subject_0: bigint,
         approve_0: boolean): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type Ledger = {
  readonly registrySalt: Uint8Array;
  readonly platformAdmin: Uint8Array;
  readonly campaignCount: bigint;
  readonly nonceSeq: bigint;
  registered: {
    isEmpty(): boolean;
    size(): bigint;
    member(elem_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<Uint8Array>
  };
  metadataCommitment: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  fundingColor: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  priceNum: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  priceDen: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  targetFunding: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  maxAllocation: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  minPledge: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  maxPledge: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  selfServeThreshold: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  deadline: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  organizerKey: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  campaignAdminKey: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  reviewerKeys: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array[];
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array[]]>
  };
  requirePublicationApproval: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<[Uint8Array, boolean]>
  };
  feeBps: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  status: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): CampaignStatus;
    [Symbol.iterator](): Iterator<[Uint8Array, CampaignStatus]>
  };
  suspended: {
    isEmpty(): boolean;
    size(): bigint;
    member(elem_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<Uint8Array>
  };
  sold: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  received: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  settleCount: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  cancelCount: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  vault: {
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
  feeVault: {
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
  feesCollected: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  feeTaken: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  withdrawn: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  evidenceHash: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  evidenceRound: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  attestStatus: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): AttestStatus;
    [Symbol.iterator](): Iterator<[Uint8Array, AttestStatus]>
  };
  approvalCount: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  rejectionCount: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  votes: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Vote;
    [Symbol.iterator](): Iterator<[Uint8Array, Vote]>
  };
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               salt_0: Uint8Array): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
