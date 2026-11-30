import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type Witnesses<PS> = {
}

export type ImpureCircuits<PS> = {
  wrap(context: __compactRuntime.CircuitContext<PS>,
       recipient_0: { bytes: Uint8Array },
       amount_0: bigint,
       nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  unwrap(context: __compactRuntime.CircuitContext<PS>,
         coin_0: { nonce: Uint8Array, color: Uint8Array, value: bigint },
         to_0: { bytes: Uint8Array }): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  wrap(context: __compactRuntime.CircuitContext<PS>,
       recipient_0: { bytes: Uint8Array },
       amount_0: bigint,
       nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  unwrap(context: __compactRuntime.CircuitContext<PS>,
         coin_0: { nonce: Uint8Array, color: Uint8Array, value: bigint },
         to_0: { bytes: Uint8Array }): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
  shieldedDomain(): Uint8Array;
}

export type Circuits<PS> = {
  shieldedDomain(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  wrap(context: __compactRuntime.CircuitContext<PS>,
       recipient_0: { bytes: Uint8Array },
       amount_0: bigint,
       nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  unwrap(context: __compactRuntime.CircuitContext<PS>,
         coin_0: { nonce: Uint8Array, color: Uint8Array, value: bigint },
         to_0: { bytes: Uint8Array }): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type Ledger = {
  readonly underlying: Uint8Array;
  readonly reserve: bigint;
  readonly totalWrapped: bigint;
  readonly totalUnwrapped: bigint;
  readonly wrapCount: bigint;
  readonly unwrapCount: bigint;
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               underlyingColor_0: Uint8Array): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
