// Settlement EXECUTION (node only). One SettlementBatch → one on-chain tx:
//
//   createUnprovenCallTx(settle(id, totalAlloc, totalPay))
//   → ContractCallPrototype in the GUARANTEED slot → Intent.new(ttl).addCall
//   → Transaction.fromParts(network, guaranteedOffer, undefined, intent)
//   → prove the call ALONE (proofProvider.proveTx)
//   → .merge(each proven pledge offer)            (legal: only one side has a contract call)
//   → assert imbalances(0) ≥ 0 per token (dust excluded) and funding/allocation net exactly 0
//   → preflight serialized size ≤ ceiling
//   → wallet.balanceTx (balanceUnboundTransaction → signRecipe → finalizeRecipe) → submitTx
//   → publicDataProvider.watchForTxData(txId) until finalized
//   → batch CONFIRMED with a real TxRef, or FAILED with the error.
//
// Pattern: ~/openpalm-research/zswap-presale/packages/operator/src/real-buyer.ts.
// STATUS: typechecks; NOT RUN against a network (no funded wallet / proof server yet).
// Heavy modules are imported lazily so the pure planner stays WASM-free.
import type { CircuitName, Hex, NetworkId, TxRef } from '@/lib/chain/types';
import type { MidnightProvider, ProofProvider, PublicDataProvider, WalletProvider, ZKConfigProvider, PrivateStateProvider } from '@midnight-ntwrk/midnight-js-types';
import type { OfferLiveness, SettlementBatch } from '@/types/offers';
import { redact, toChainError } from '@/lib/midnight/errors';

/** Ledger hard limit; we keep headroom for the balancing inputs/outputs the wallet adds. */
export const DEFAULT_MAX_TX_BYTES = 1_048_576 - 64 * 1024;

export interface ExecuteDeps {
  network: NetworkId;
  registryAddress: Hex;
  fundingColor: Hex;
  allocationColor: Hex;
  /** offerId → raw proven offer bytes (DecodedOffer.rawBytes). */
  offerBytes: ReadonlyMap<Hex, Uint8Array>;
  providers: {
    publicDataProvider: PublicDataProvider;
    zkConfigProvider: ZKConfigProvider<string>;
    proofProvider: ProofProvider;
    privateStateProvider: PrivateStateProvider<string, unknown>;
    walletProvider: WalletProvider;
  };
  /** Balances (DUST) + submits: MidnightWalletProvider satisfies both. */
  wallet: WalletProvider & MidnightProvider;
  /** Compiled registry with witnesses (NodeCompiledRegistry). */
  compiledContract: unknown;
  privateStateId: string;
  /**
   * Settler's registry private state (organizer or admin secret, needed below
   * the self-serve threshold). Written to the private-state provider for this
   * call only. Never logged.
   */
  privateState?: unknown;
  /** Fresh liveness right before proving; any non-LIVE offer aborts the batch. */
  recheckLive?: (offerIds: Hex[]) => Promise<ReadonlyMap<Hex, OfferLiveness>>;
  maxTxBytes?: number;
  ttlMs?: number;
  confirmTimeoutMs?: number;
  onStatus?: (b: SettlementBatch) => void;
  now?: () => Date;
}

const lc = (h: string): Hex => h.trim().toLowerCase().replace(/^0x/, '');

function fromHex(h: string): Uint8Array {
  const n = lc(h);
  const out = new Uint8Array(n.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(n.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export class SettlementAbort extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettlementAbort';
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Checks that need no network; exported for tests. Throws SettlementAbort. */
export function preconditions(batch: SettlementBatch, deps: Pick<ExecuteDeps, 'offerBytes'>): Uint8Array[] {
  // The caller claims a batch with a compare-and-set PLANNED → PROVING before executing it, so both are valid here.
  if (batch.status !== 'PLANNED' && batch.status !== 'PROVING') throw new SettlementAbort(`Batch is ${batch.status}, not PLANNED.`);
  if (batch.offerIds.length === 0) throw new SettlementAbort('Batch has no offers.');
  if (batch.totalAllocation <= 0n || batch.totalFunding <= 0n) throw new SettlementAbort('Batch totals must be positive.');
  if (new Set(batch.offerIds.map(lc)).size !== batch.offerIds.length) throw new SettlementAbort('Batch lists the same offer twice.');
  const out: Uint8Array[] = [];
  for (const id of batch.offerIds) {
    const b = deps.offerBytes.get(lc(id));
    if (!b || b.length === 0) throw new SettlementAbort(`Offer ${lc(id).slice(0, 12)}… bytes are missing.`);
    out.push(b);
  }
  return out;
}

/** imbalances(0) check: every token ≥ 0 (dust excluded), funding and allocation exactly 0. */
export function checkNetZero(
  imbalances: Map<{ tag: string; raw?: string }, bigint>,
  fundingColor: Hex,
  allocationColor: Hex,
): void {
  let fund = 0n;
  let alloc = 0n;
  for (const [tt, v] of imbalances) {
    if (tt.tag === 'dust') continue;
    const raw = lc(tt.raw ?? '');
    if (v < 0n) throw new SettlementAbort(`Merged transaction is short ${-v} of token ${raw.slice(0, 12)}…`);
    if (tt.tag === 'shielded' && raw === lc(fundingColor)) fund += v;
    if (tt.tag === 'shielded' && raw === lc(allocationColor)) alloc += v;
  }
  if (fund !== 0n) throw new SettlementAbort(`Funding does not net to 0 (surplus ${fund}).`);
  if (alloc !== 0n) throw new SettlementAbort(`Allocation does not net to 0 (surplus ${alloc}).`);
}

export async function executeBatch(batch: SettlementBatch, deps: ExecuteDeps): Promise<SettlementBatch> {
  const now = deps.now ?? (() => new Date());
  let current: SettlementBatch = { ...batch };
  const set = (patch: Partial<SettlementBatch>) => {
    current = { ...current, ...patch };
    deps.onStatus?.(current);
    return current;
  };
  try {
    const raws = preconditions(batch, deps);

    if (deps.recheckLive) {
      const fresh = await deps.recheckLive(batch.offerIds.map(lc));
      for (const id of batch.offerIds) {
        const l = fresh.get(lc(id));
        // Planning moves a batch's offers LIVE → SETTLEMENT_PENDING, so that is the expected state here.
        if (!l || (l.status !== 'LIVE' && l.status !== 'SETTLEMENT_PENDING')) {
          throw new SettlementAbort(`Offer ${lc(id).slice(0, 12)}… is ${l?.status ?? 'unknown'} now; batch abandoned before proving.`);
        }
      }
    }

    const [{ createUnprovenCallTx }, ledger, codec, handles] = await Promise.all([
      import('@midnight-ntwrk/midnight-js-contracts'),
      import('@midnight-ntwrk/midnight-js-protocol/v9'),
      import('@/lib/midnight/offers/codec'),
      import('@/lib/midnight/handles'),
    ]);
    const { ContractCallPrototype, Intent, Transaction, communicationCommitmentRandomness } = ledger;

    const p = deps.providers;
    const addr = lc(deps.registryAddress);
    if (deps.privateState !== undefined) {
      await p.privateStateProvider.forContract(addr).set(deps.privateStateId, deps.privateState);
    }

    set({ status: 'PROVING' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call: any = await createUnprovenCallTx(p as never, {
      compiledContract: deps.compiledContract,
      contractAddress: addr,
      circuitId: 'settle',
      privateStateId: deps.privateStateId,
      args: [fromHex(batch.campaignId), batch.totalAllocation, batch.totalFunding],
    } as never);
    const partitioned = call.public.partitionedTranscript as [unknown, unknown];
    const transcript = partitioned[0] ?? partitioned[1];
    if (!transcript) throw new SettlementAbort('settle produced no public transcript.');

    const onChain = await p.publicDataProvider.queryContractState(addr);
    if (!onChain) throw new SettlementAbort('Registry contract not found on chain.');
    const op = handles.ledgerContractState(onChain).operation('settle');
    if (!op) throw new SettlementAbort('settle operation not found on the registry contract.');
    const vk = (op as { verifierKey?: Uint8Array | null }).verifierKey;
    if (!vk) throw new SettlementAbort('settle has no verifier key on the registry contract.');
    const { createHash } = await import('node:crypto');

    const proto = new ContractCallPrototype(
      addr,
      'settle',
      op,
      transcript as never, // guaranteed slot: the call must succeed atomically with the merged offers
      undefined,
      call.private.privateTranscriptOutputs,
      call.private.input,
      call.private.output,
      communicationCommitmentRandomness(),
      // Ledger 9 key location: contract-qualified, with the hash of the deployed verifier key,
      // exactly as midnight-js builds it. A bare circuit name is not resolvable by the prover.
      `contract:${addr}/settle?vk=${createHash('sha256').update(vk).digest('hex')}`,
    );
    const ttl = new Date(now().getTime() + (deps.ttlMs ?? 30 * 60_000));
    const intent = Intent.new(ttl).addCall(proto);
    // midnight-js 5 hands back an era-tagged handle; take its Ledger 9 guaranteed offer.
    const built = handles.unprovenFromHandle(call.private.unprovenTx);
    // Ledger 9 / midnight-js 5 partition a coin-moving call into the FALLIBLE segment, so the built
    // transaction has no guaranteed offer. Pledge offers are proven for segment 0 and tokens must
    // net to zero within a segment, so the settle call and its contract-owned output are placed in
    // segment 0 here (the call's transcript is already passed in the guaranteed slot above).
    let guaranteed = built.guaranteedOffer;
    if (!guaranteed) {
      const { ZswapOutput, ZswapOffer } = ledger;
      const hex = (v: Uint8Array | string) => (typeof v === 'string' ? lc(v) : Buffer.from(v).toString('hex'));
      // midnight-js hands back the decoded local state: { type, nonce } as hex and value as bigint or decimal string.
      type LocalOut = { coinInfo: { nonce: Uint8Array | string; type: Uint8Array | string; value: bigint | string | number }; recipient: { is_left: boolean } };
      const z = call.private.nextZswapLocalState as { outputs: LocalOut[]; inputs: unknown[] };
      if (process.env.SETTLEMENT_DEBUG === '1') console.error('[settlement] local zswap outputs:', JSON.stringify(z.outputs, (_k, v) => (typeof v === 'bigint' ? `${v}n` : v instanceof Uint8Array ? `hex:${Buffer.from(v).toString('hex')}` : v)).slice(0, 900), '| keys', Object.keys(z));
      if (z.inputs.length > 0) {
        // A later settlement merges into the existing vault coin (a contract-owned input and a
        // transient). Building that for segment 0 is not implemented yet: fail closed.
        throw new SettlementAbort('This campaign already holds a vault coin; settling into an existing vault is not supported on Ledger 9 yet.');
      }
      for (const o of z.outputs) {
        if (o.recipient.is_left) throw new SettlementAbort('settle produced a user-addressed output; refusing to build it.');
        const type = hex(o.coinInfo.type);
        const value = BigInt(o.coinInfo.value);
        const out = ZswapOutput.newContractOwned({ type, nonce: hex(o.coinInfo.nonce), value }, 0, addr);
        const part = ZswapOffer.fromOutput(out, type, value);
        guaranteed = guaranteed ? guaranteed.merge(part) : part;
      }
    }
    const unproven = Transaction.fromParts(deps.network, guaranteed, undefined, intent);

    if (process.env.SETTLEMENT_DEBUG === '1') {
      const show = (m: Map<{ tag: string; raw?: string }, bigint>) => [...m].map(([k, v]) => `${k.tag}:${(k.raw ?? '').slice(0, 8)}=${v}`).join(' ');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b: any = built;
      console.error('[settlement] transcripts guaranteed/fallible:', Boolean(partitioned[0]), Boolean(partitioned[1]));
      console.error('[settlement] built offers: guaranteed', b.guaranteedOffer ? `in=${b.guaranteedOffer.inputs.length} out=${b.guaranteedOffer.outputs.length} deltas=${show(b.guaranteedOffer.deltas ?? new Map())}` : 'none', '| fallible', b.fallibleOffer ? [...b.fallibleOffer.keys()].join(',') || 'empty' : 'none');
      console.error('[settlement] built tx imbalances seg0:', show(b.imbalances(0)), '| seg1:', (() => { try { return show(b.imbalances(1)); } catch { return 'n/a'; } })());
      console.error('[settlement] assembled imbalances seg0:', show(unproven.imbalances(0) as never));
      if (process.env.SETTLEMENT_DRY_RUN === '1') throw new SettlementAbort('dry run: stopped before proving.');
    }
    let merged = handles.unboundFromHandle(await p.proofProvider.proveTx(handles.unprovenHandle(unproven)));
    for (let i = 0; i < raws.length; i++) {
      const { tx, header } = codec.deserializeOffer(raws[i]!);
      if (header.stage !== 'proven-unbound') {
        // Fail closed: merging a bound (Lace-shaped) or unproven offer into the
        // unbound settle tx is not verified yet (PoC item for Agent 1).
        throw new SettlementAbort(`Offer ${lc(batch.offerIds[i]!).slice(0, 12)}… is ${header.stage}; only proven-unbound offers can be merged.`);
      }
      if (codec.hasContractActions(tx)) throw new SettlementAbort('A pledge offer carries a contract call; it cannot be merged with settle.');
      merged = merged.merge(tx as unknown as typeof merged);
    }

    checkNetZero(merged.imbalances(0) as never, deps.fundingColor, deps.allocationColor);
    const size = merged.serialize().length;
    const ceiling = deps.maxTxBytes ?? DEFAULT_MAX_TX_BYTES;
    if (size > ceiling) throw new SettlementAbort(`Merged transaction is ${size} bytes, over the ${ceiling}-byte ceiling; plan smaller batches.`);

    const finalized = await deps.wallet.balanceTx(handles.unboundHandle(merged), ttl);
    const txId = await deps.wallet.submitTx(finalized);
    set({ status: 'SUBMITTED' });

    const data = await withTimeout(p.publicDataProvider.watchForTxData(txId), deps.confirmTimeoutMs ?? 15 * 60_000, 'Waiting for inclusion');
    if (data.status !== 'SucceedEntirely') throw new SettlementAbort(`Settlement transaction was included but ${data.status}.`);
    const tx: TxRef = {
      txId: lc(String(data.txId)),
      txHash: lc(String(data.txHash)),
      blockHeight: typeof data.blockHeight === 'number' ? data.blockHeight : null,
      // 'settle' is not yet in the frozen CircuitName union (Request for lead).
      circuit: 'settle' as unknown as CircuitName,
      contractAddress: addr,
      network: deps.network,
      finalizedAt: now().toISOString(),
    };
    return set({ status: 'CONFIRMED', tx, error: undefined });
  } catch (e) {
    // Server-side operators can opt in to the raw cause; it never reaches the API response.
    if (process.env.SETTLEMENT_DEBUG === '1') console.error('[settlement] raw failure:', e);
    const message = e instanceof SettlementAbort ? e.message : toChainError(e, 'Settlement failed.').message;
    return set({ status: 'FAILED', tx: null, error: redact(message) });
  }
}
