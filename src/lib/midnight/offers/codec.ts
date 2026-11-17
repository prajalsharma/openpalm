// Offer File codec (MIP-0005 / MIP-0006 shape). PURE: no network, no wallet,
// no secrets. Used by the node builder, the browser adapter, the settlement
// engine (Agent 2) and the offer indexer (Agent 3).
//
// Verified against the installed ledger-v8 8.1.2 (see docs/OFFER_FILE_VALIDATION_REPORT.md):
//   * A serialized Transaction starts with an ASCII header
//       midnight:transaction[v9](<signature>,<proof>,<binding>):
//     whose three parts name the stage, e.g.
//       (signature[v1],proof-preimage,embedded-fr[v1])      unproven, unbound   → markers signature/pre-proof/pre-binding
//       (signature[v1],proof,embedded-fr[v1])               proven,  unbound    → markers signature/proof/pre-binding  (what prove() yields: THE offer shape)
//       (signature[v1],proof,pedersen-schnorr[v1])          proven,  bound      → markers signature/proof/binding      (MIP-0005 reference / Lace-shaped)
//       (signature[v1],(),pedersen[v1])                     proof-erased        → markers signature/no-proof/no-binding
//       ((),...)                                            signature-erased
//     `Transaction.deserialize` throws unless the markers match the header
//     exactly, so we read the header first and pick the markers from it.
//     This is why the MIP reference's hard-coded ('signature','proof','binding')
//     rejects an offer produced by `proveTx` (pre-binding) and the presale's
//     hard-coded 'pre-binding' rejects a Lace-bound one; we support both.
//   * The network id is embedded in the body; `wellFormed` against a blank
//     LedgerState of another network throws "invalid network ID - expect 'x'
//     found 'y'", which we use (with every proof/signature check off) to read it.
//   * `wellFormed` with verifyNativeProofs=true PASSES on an UNPROVEN tx (there
//     is nothing to verify at the pre-proof stage), so "is this proven" must
//     come from the header, never from wellFormed alone.
//   * offerId = sha256(raw transaction bytes), lowercase hex (never of the bech32).
import {
  LedgerState,
  Transaction,
  WellFormedStrictness,
  type Bindingish,
  type Proofish,
  type Signaturish,
  type ZswapInput,
  type ZswapOffer,
} from '@midnight-ntwrk/ledger-v8';
import { OFFER_HRP, OfferFiles } from '@effectstream/mip-zswap-offer/mip5';
import type { Hex, NetworkId } from '@/lib/chain/types';
import type { AssetKind, DecodedOffer, OfferBackingInput, OfferLeg } from '@/types/offers';

export type AnyTx = Transaction<Signaturish, Proofish, Bindingish>;

export type OfferStage = 'unproven' | 'proven-unbound' | 'proven-bound' | 'proof-erased';

export interface OfferHeader {
  /** Serialization version from the header tag, e.g. 9 for ledger 8.1.x. */
  version: number;
  signature: 'signature' | 'signature-erased';
  proof: 'pre-proof' | 'proof' | 'no-proof';
  binding: 'pre-binding' | 'binding' | 'no-binding';
  stage: OfferStage;
  /** The raw header text between the parentheses, for diagnostics. */
  raw: string;
}

export type OfferCodecErrorCode =
  | 'BAD_ENCODING'
  | 'BAD_HEADER'
  | 'BAD_DESERIALIZE'
  | 'NOT_PROVEN'
  | 'PROOF_ERASED'
  | 'SIGNATURE_ERASED'
  | 'NO_INPUT'
  | 'ONE_SIDED'
  | 'HAS_CONTRACT_ACTIONS'
  | 'UNKNOWN_NETWORK'
  | 'WRONG_NETWORK'
  | 'TOO_LARGE'
  | 'PROOF_INVALID';

export class OfferCodecError extends Error {
  constructor(
    readonly code: OfferCodecErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OfferCodecError';
  }
}

/** Ledger hard limit (transaction_byte_limit, read from Preview ledger parameters). */
export const LEDGER_TX_BYTE_LIMIT = 1_048_576;
/** Our acceptance limit for a single pledge offer (1-in/2-out proven ≈ 15 KB). */
export const MAX_OFFER_BYTES = 128 * 1024;

export { OFFER_HRP };

// ───────── bytes / bech32 / id ─────────

const HEADER_RE = /^midnight:transaction\[v(\d+)\]\((.*?)\):/;

/** Reads the stage markers from the serialized transaction's ASCII header. */
export function parseOfferHeader(bytes: Uint8Array): OfferHeader {
  let text = '';
  const n = Math.min(bytes.length, 96);
  for (let i = 0; i < n; i++) text += String.fromCharCode(bytes[i]!);
  const m = HEADER_RE.exec(text);
  if (!m) throw new OfferCodecError('BAD_HEADER', 'Not a serialized Midnight transaction (missing header tag).');
  const version = Number(m[1]);
  const raw = m[2]!;
  // The header lists (signature, proof, binding). Each part is either a tagged
  // name like `signature[v1]` or `()` for an erased/absent component.
  const parts = splitHeaderParts(raw);
  if (parts.length !== 3) throw new OfferCodecError('BAD_HEADER', `Unexpected transaction header "${raw}".`);
  const [sigPart, proofPart, bindPart] = parts as [string, string, string];
  const signature = sigPart.startsWith('signature') ? 'signature' : 'signature-erased';
  let proof: OfferHeader['proof'];
  if (proofPart.startsWith('proof-preimage')) proof = 'pre-proof';
  else if (proofPart.startsWith('proof')) proof = 'proof';
  else proof = 'no-proof';
  let binding: OfferHeader['binding'];
  if (bindPart.startsWith('embedded-fr')) binding = 'pre-binding';
  else if (bindPart.startsWith('pedersen-schnorr')) binding = 'binding';
  else binding = 'no-binding';
  let stage: OfferStage;
  if (proof === 'no-proof') stage = 'proof-erased';
  else if (proof === 'pre-proof') stage = 'unproven';
  else stage = binding === 'binding' ? 'proven-bound' : 'proven-unbound';
  return { version, signature, proof, binding, stage, raw };
}

function splitHeaderParts(raw: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of raw) {
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** `swapoffer1…` (any case) or raw bytes → raw bytes. */
export function offerBytes(input: string | Uint8Array): Uint8Array {
  if (input instanceof Uint8Array) return input;
  const s = input.trim();
  const lower = s.toLowerCase();
  if (!lower.startsWith(`${OFFER_HRP}1`)) {
    throw new OfferCodecError('BAD_ENCODING', `Expected a "${OFFER_HRP}1…" string.`);
  }
  // bech32m is case-insensitive but must not mix cases.
  if (s !== lower && s !== s.toUpperCase()) throw new OfferCodecError('BAD_ENCODING', 'Mixed-case bech32m string.');
  try {
    return OfferFiles.decode(lower);
  } catch (e) {
    throw new OfferCodecError('BAD_ENCODING', `bech32m decode failed: ${msg(e)}`);
  }
}

/** Proven transaction or raw bytes → `swapoffer1…` (bech32m, HRP `swapoffer`, no 90-char limit). */
export function encodeOffer(tx: AnyTx | Uint8Array): string {
  return OfferFiles.encode(tx instanceof Uint8Array ? tx : tx.serialize());
}

/** sha256(raw bytes), lowercase hex. The content address of an offer. */
export function offerIdOf(bytes: Uint8Array): Hex {
  return OfferFiles.offerId(bytes);
}

/** Deserialize with the markers the header names. */
export function deserializeOffer(bytes: Uint8Array): { tx: AnyTx; header: OfferHeader } {
  const header = parseOfferHeader(bytes);
  try {
    const tx = Transaction.deserialize<Signaturish, Proofish, Bindingish>(header.signature, header.proof, header.binding, bytes);
    return { tx, header };
  } catch (e) {
    throw new OfferCodecError('BAD_DESERIALIZE', `Transaction.deserialize(${header.raw}) failed: ${msg(e)}`);
  }
}

// ───────── inspection (pure, cheap) ─────────

type ShieldedOffer = ZswapOffer<Proofish>;

function shieldedOffersOf(tx: AnyTx): ShieldedOffer[] {
  const out: ShieldedOffer[] = [];
  if (tx.guaranteedOffer) out.push(tx.guaranteedOffer);
  if (tx.fallibleOffer) for (const o of tx.fallibleOffer.values()) if (o) out.push(o);
  return out;
}

function segmentIdsOf(tx: AnyTx): number[] {
  const ids = new Set<number>([0]);
  if (tx.intents) for (const k of tx.intents.keys()) ids.add(k);
  if (tx.fallibleOffer) for (const k of tx.fallibleOffer.keys()) ids.add(k);
  return [...ids].sort((a, b) => a - b);
}

const kindOf = (tag: string): AssetKind => (tag === 'unshielded' ? 'UNSHIELDED' : 'SHIELDED');

/**
 * Net value vector over every segment (dust ignored): delta > 0 is what the
 * maker GIVES (more input than output), delta < 0 is what the maker WANTS.
 * Derived from the transaction itself, never from maker metadata.
 */
export function deriveLegs(tx: AnyTx): { gives: OfferLeg[]; wants: OfferLeg[] } {
  const merged = new Map<string, { token: Hex; type: AssetKind; delta: bigint }>();
  for (const seg of segmentIdsOf(tx)) {
    for (const [tt, delta] of tx.imbalances(seg)) {
      if (tt.tag === 'dust') continue;
      if (tt.tag !== 'shielded' && tt.tag !== 'unshielded') continue;
      const token = tt.raw.toLowerCase();
      const type = kindOf(tt.tag);
      const key = `${type}:${token}`;
      const prev = merged.get(key);
      if (prev) prev.delta += delta;
      else merged.set(key, { token, type, delta });
    }
  }
  const gives: OfferLeg[] = [];
  const wants: OfferLeg[] = [];
  for (const { token, type, delta } of merged.values()) {
    if (delta > 0n) gives.push({ token, amount: delta, type });
    else if (delta < 0n) wants.push({ token, amount: -delta, type });
  }
  const byToken = (a: OfferLeg, b: OfferLeg) => a.token.localeCompare(b.token);
  return { gives: gives.sort(byToken), wants: wants.sort(byToken) };
}

/** Every shielded nullifier the offer consumes (inputs + transients, all segments), lowercase hex. */
export function inputNullifiers(tx: AnyTx): Hex[] {
  const out: Hex[] = [];
  for (const o of shieldedOffersOf(tx)) {
    for (const i of o.inputs) out.push(i.nullifier.toLowerCase());
    for (const t of o.transients) out.push(t.nullifier.toLowerCase());
  }
  return out;
}

/** Commitments of every shielded output (all segments), lowercase hex. */
export function outputCommitments(tx: AnyTx): Hex[] {
  const out: Hex[] = [];
  for (const o of shieldedOffersOf(tx)) for (const x of o.outputs) out.push(x.commitment.toLowerCase());
  return out;
}

/** Does any intent carry a contract call / deploy / maintenance update? */
export function hasContractActions(tx: AnyTx): boolean {
  if (!tx.intents) return false;
  for (const intent of tx.intents.values()) if (intent.actions.length > 0) return true;
  return false;
}

/** Earliest intent TTL, if the offer has intents (a pure Zswap offer has none). */
export function earliestIntentTtl(tx: AnyTx): Date | null {
  if (!tx.intents) return null;
  let min: Date | null = null;
  for (const intent of tx.intents.values()) {
    const t = intent.ttl;
    if (t instanceof Date && (!min || t.getTime() < min.getTime())) min = t;
  }
  return min;
}

// Merkle root of a shielded input, read from its serialized bytes. ledger-v8
// exposes `nullifier` but no root getter. Layout (verified on 8.1.2):
//   "midnight:zswap-input[v2](<proof-stage>):" + framing, then
//   nullifier (32) · value commitment (32) · contract-address Option (1) ·
//   SCALE run = the root, first byte 0x73 ⇒ 33 bytes (0x73 + 32 LE bytes).
// The 33-byte run equals the indexer's Block.zswapMerkleTreeRoot (66 hex chars).
const INPUT_TAG = 'midnight:zswap-input[v2]';
const ROOT_GAP_AFTER_NULLIFIER = 33;

function scaleRunLength(first: number): number {
  switch (first & 0b11) {
    case 0b00:
      return 1;
    case 0b01:
      return 2;
    case 0b10:
      return 4;
    default:
      return (first >> 2) + 5;
  }
}

function hexOf(b: Uint8Array): Hex {
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i]!.toString(16).padStart(2, '0');
  return s;
}

function indexOfBytes(hay: Uint8Array, needle: Uint8Array, from = 0): number {
  outer: for (let i = from; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

function bytesOfHex(h: string): Uint8Array {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** The Merkle root an input's proof cites (fail-closed: throws on any layout surprise). */
export function extractInputRoot(input: ZswapInput<Proofish>): Hex {
  const ser = input.serialize();
  const nul = bytesOfHex(input.nullifier);
  if (nul.length !== 32) throw new OfferCodecError('BAD_DESERIALIZE', `Unexpected nullifier length ${nul.length}.`);
  const nulOff = indexOfBytes(ser, nul);
  if (nulOff < 0) throw new OfferCodecError('BAD_DESERIALIZE', 'Nullifier not found in serialized input.');
  let header = '';
  for (let i = 0; i < nulOff; i++) header += String.fromCharCode(ser[i]!);
  if (!header.includes(INPUT_TAG)) {
    throw new OfferCodecError('BAD_DESERIALIZE', `Input tag "${INPUT_TAG}" missing; serialization layout changed.`);
  }
  const rootOff = nulOff + 32 + ROOT_GAP_AFTER_NULLIFIER;
  if (rootOff >= ser.length) throw new OfferCodecError('BAD_DESERIALIZE', 'Root offset past end of input.');
  const len = scaleRunLength(ser[rootOff]!);
  if (len < 1 || len > 33 || rootOff + len > ser.length) {
    throw new OfferCodecError('BAD_DESERIALIZE', `Implausible root run length ${len}.`);
  }
  return hexOf(ser.subarray(rootOff, rootOff + len));
}

/** Backing inputs with nullifier + cited root (shielded inputs only; transients have no chain root). */
export function backingInputs(tx: AnyTx): OfferBackingInput[] {
  const out: OfferBackingInput[] = [];
  for (const o of shieldedOffersOf(tx)) {
    for (const i of o.inputs) out.push({ nullifier: i.nullifier.toLowerCase(), type: 'SHIELDED', root: extractInputRoot(i) });
    for (const t of o.transients) out.push({ nullifier: t.nullifier.toLowerCase(), type: 'SHIELDED' });
  }
  return out;
}

const LEDGER_NETWORKS: readonly NetworkId[] = ['undeployed', 'preview', 'preprod'];

/**
 * The network id embedded in the transaction. Serialized as a SCALE-compact
 * length-prefixed ASCII string near the end of the body (verified on 8.1.2 for
 * unproven, proven and proof-erased stages: `0x1c "preview"`, `0x28 "undeployed"`,
 * ~34 bytes before the end). We scan the tail for exactly one known id.
 * Note: the ledger's own check (`wellFormed` against a blank state) is NOT
 * usable as a probe: it verifies Zswap proofs even with verifyNativeProofs=false.
 */
export function detectNetwork(tx: AnyTx | Uint8Array): NetworkId {
  const bytes = tx instanceof Uint8Array ? tx : tx.serialize();
  const tail = bytes.subarray(Math.max(0, bytes.length - 160));
  const hits: NetworkId[] = [];
  for (const id of LEDGER_NETWORKS) {
    const needle = new Uint8Array(id.length + 1);
    needle[0] = id.length << 2;
    for (let i = 0; i < id.length; i++) needle[i + 1] = id.charCodeAt(i);
    if (indexOfBytes(tail, needle) >= 0) hits.push(id);
  }
  if (hits.length === 1) return hits[0]!;
  throw new OfferCodecError('UNKNOWN_NETWORK', hits.length ? `Ambiguous network id (${hits.join(', ')}).` : 'No known network id in the offer.');
}

/** True when the header says the shielded proofs are present (not pre-proof, not erased). */
export function isProvenShielded(input: AnyTx | Uint8Array): boolean {
  const bytes = input instanceof Uint8Array ? input : input.serialize();
  return parseOfferHeader(bytes).proof === 'proof';
}

/** Strictness for verifying an OPEN offer: proofs + signatures on, balancing + limits off. */
export function offerStrictness(): WellFormedStrictness {
  const s = new WellFormedStrictness();
  s.enforceBalancing = false;
  s.verifyNativeProofs = true;
  s.verifyContractProofs = true;
  s.verifySignatures = true;
  s.enforceLimits = false;
  return s;
}

/**
 * Cryptographic check (CPU-heavy, still pure): verifies the offer's ZK proofs
 * and signatures against a blank state of `network`. Rejects forged coins.
 * Note: only meaningful when `isProvenShielded` is true.
 */
export function verifyOfferProofs(tx: AnyTx, network: NetworkId, tblock: Date = new Date()): { ok: true } | { ok: false; reason: string } {
  if (!isProvenShielded(tx)) return { ok: false, reason: 'transaction is not at the proven stage' };
  try {
    tx.wellFormed(LedgerState.blank(network), offerStrictness(), tblock);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: msg(e) };
  }
}

// ───────── decode ─────────

export interface DecodeOptions {
  /** Reject offers whose embedded network differs. */
  network?: NetworkId;
  /** Default true: reject unproven / proof-erased offers. */
  requireProven?: boolean;
  /** Default true: reject give-only / want-only offers. */
  requireTwoSided?: boolean;
  /** Default true: a pledge offer is a bare Zswap offer; reject contract calls. */
  rejectContractActions?: boolean;
  /** Default MAX_OFFER_BYTES. */
  maxBytes?: number;
}

export interface DecodedOfferWithTx extends DecodedOffer {
  tx: AnyTx;
  header: OfferHeader;
  /** Segments touched (0 for a pure guaranteed offer). */
  segments: number[];
  intentTtl: Date | null;
}

/** Structural decode of an offer; throws OfferCodecError with a code. Never verifies proofs (see verifyOfferProofs). */
export function decodeOffer(input: string | Uint8Array, opts: DecodeOptions = {}): DecodedOfferWithTx {
  const { requireProven = true, requireTwoSided = true, rejectContractActions = true, maxBytes = MAX_OFFER_BYTES } = opts;
  const rawBytes = offerBytes(input);
  if (rawBytes.length > maxBytes) {
    throw new OfferCodecError('TOO_LARGE', `Offer is ${rawBytes.length} bytes; limit ${maxBytes}.`);
  }
  const { tx, header } = deserializeOffer(rawBytes);
  if (requireProven) {
    if (header.stage === 'proof-erased') throw new OfferCodecError('PROOF_ERASED', 'Offer has its proofs erased.');
    if (header.stage === 'unproven') throw new OfferCodecError('NOT_PROVEN', 'Offer is not proven (proof-preimage stage).');
    if (header.signature === 'signature-erased') throw new OfferCodecError('SIGNATURE_ERASED', 'Offer has its signatures erased.');
  }
  if (rejectContractActions && hasContractActions(tx)) {
    throw new OfferCodecError('HAS_CONTRACT_ACTIONS', 'A pledge offer must not carry contract calls.');
  }
  const network = detectNetwork(rawBytes);
  if (opts.network && opts.network !== network) {
    throw new OfferCodecError('WRONG_NETWORK', `Offer is for ${network}, expected ${opts.network}.`);
  }
  const inputs = backingInputs(tx);
  if (inputs.length === 0) throw new OfferCodecError('NO_INPUT', 'Offer spends nothing (no shielded input).');
  const { gives, wants } = deriveLegs(tx);
  if (requireTwoSided && (gives.length === 0 || wants.length === 0)) {
    throw new OfferCodecError('ONE_SIDED', `Expected ≥1 give and ≥1 want; got ${gives.length} give(s), ${wants.length} want(s).`);
  }
  return {
    offerId: offerIdOf(rawBytes),
    rawBytes,
    bech32: encodeOffer(rawBytes),
    network,
    gives,
    wants,
    inputs,
    outputCommitments: outputCommitments(tx),
    segment: 0,
    sizeBytes: rawBytes.length,
    tx,
    header,
    segments: segmentIdsOf(tx),
    intentTtl: earliestIntentTtl(tx),
  };
}

/** The frozen DecodedOffer only (drops tx/header), e.g. for storage or JSON. */
export function toDecodedOffer(d: DecodedOfferWithTx): DecodedOffer {
  const { tx: _tx, header: _h, segments: _s, intentTtl: _t, ...rest } = d;
  return rest;
}

/** JSON-safe view (bigint → decimal string, bytes dropped). */
export function decodedOfferToJson(d: DecodedOffer): Record<string, unknown> {
  return {
    offerId: d.offerId,
    network: d.network,
    sizeBytes: d.sizeBytes,
    bech32Chars: d.bech32.length,
    gives: d.gives.map((l) => ({ ...l, amount: l.amount.toString() })),
    wants: d.wants.map((l) => ({ ...l, amount: l.amount.toString() })),
    inputs: d.inputs,
    outputCommitments: d.outputCommitments,
    segment: d.segment,
  };
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
