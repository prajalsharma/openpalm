// Shared fixture for the adversarial simulator suites (Agent 5).
//
// Every rejection test goes through `rejectsUnchanged`, which asserts the exact
// assert message AND that the full public ledger (every field, every map
// entry, bigints included) and the private state are byte-for-byte identical
// before and after the failed call.
import { randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import { Sim, expectRejects } from '../helpers/sim.js';
import {
  CampaignStatus,
  Contract,
  MilestoneStatus,
  ledger,
  pureCircuits,
  type Ledger,
} from '../../contracts/managed/CampaignEscrow/contract/index.js';
import { createPrivateState, toHex, witnesses, type CampaignPrivateState } from '../../contracts/witnesses.js';

export { CampaignStatus, MilestoneStatus, pureCircuits, createPrivateState, toHex };

export const b32 = (): Uint8Array => new Uint8Array(randomBytes(32));
export const ZERO32 = new Uint8Array(32);
export const role = (r: string): Uint8Array => {
  const out = new Uint8Array(32);
  out.set(new TextEncoder().encode(r));
  return out;
};

export const NOW = 1_800_000_000;
export const DEADLINE = NOW + 7 * 86_400;
/** Sealed review deadline (M-1 hardening): after it, anyone may expire the campaign. */
export const REVIEW_DEADLINE = DEADLINE + 30 * 86_400;

/** tUSD has 6 decimals; the contract's minimum contribution is exactly 1 tUSD. */
export const TUSD = 1_000_000n;
/** Whole tUSD → base units. */
export const t = (n: number | bigint): bigint => BigInt(n) * TUSD;

export type EscrowSim = Sim<Contract<CampaignPrivateState>, CampaignPrivateState, Ledger>;

export interface Coin {
  nonce: Uint8Array;
  color: Uint8Array;
  value: bigint;
}
export interface Contribution {
  coin: Coin;
  secret: Uint8Array;
  milestone: number;
  /** Coin public key (hex) the contributor's wallet submitted from. */
  walletKey: string;
}

/** Exact assert messages of CampaignEscrow.compact (kept in one place). */
export const MSG = {
  notAccepting: 'Campaign is not accepting contributions',
  minimum: 'Minimum contribution is 1 tUSD',
  zeroSecret: 'Refund commitment must use a secret',
  zeroRoleKey: 'A role key was derived from an empty secret',
  reviewAfterFunding: 'The review deadline must be after the funding deadline',
  notAwaitingReview: 'Campaign is not awaiting review',
  reviewDeadline: 'The review deadline has not passed',
  deadline: 'The funding deadline has passed',
  color: "Contributions must be paid in the campaign's token",
  zero: 'A contribution must be greater than zero',
  milestone: 'Invalid milestone',
  nonceUsed: 'A coin with that nonce was already used',
  exceeds: 'Contribution exceeds what this milestone still needs',
  finalized: 'Funding has already been finalized',
  stillOpen: 'Funding is still open and the target is not reached',
  notOrganizer: 'Only the campaign organizer can do this',
  notFunded: 'Campaign is not funded',
  underReview: 'Milestone evidence is already under review or approved',
  prevFirst: 'The previous milestone must be approved first',
  notInProgress: 'Campaign is not in progress',
  noEvidence: 'Milestone has no evidence awaiting review',
  notReviewer: 'Not an authorized reviewer for this campaign',
  alreadyVoted: 'This reviewer has already voted on this evidence',
  notReleasing: 'Campaign is not releasing funds',
  noCoin: 'No such coin in escrow',
  notApproved: 'Milestone has not been approved by two reviewers',
  notBeneficiary: "Only the milestone's beneficiary can claim",
  noContribution: 'No such contribution in escrow (already refunded or released?)',
  notRefundable: 'This contribution is not refundable',
  badSecret: 'Refund secret does not match this contribution',
  notAllReleased: 'Every milestone must be released first',
  notAdmin: 'Only the platform administrator can cancel',
  cantCancel: 'Campaign can no longer be cancelled',
} as const;

export interface World {
  sim: EscrowSim;
  id: Uint8Array;
  color: Uint8Array;
  sk: { org: Uint8Array; admin: Uint8Array; r: Uint8Array[]; ben: Uint8Array[] };
  meta: Uint8Array;
  alloc: [bigint, bigint, bigint];
}

export interface DeployOpts {
  ben?: Uint8Array[];
  /** Use the all-zero secret for this role (constructor must reject). */
  zeroSecretRole?: 'organizer' | 'admin' | 'reviewer' | 'beneficiary';
  reviewDeadline?: number;
}

export async function deploy(alloc: [bigint, bigint, bigint] = [t(100), t(100), t(100)], opts: DeployOpts = {}): Promise<World> {
  const id = b32();
  const color = b32();
  const meta = b32();
  const sk = { org: b32(), admin: b32(), r: [b32(), b32(), b32()], ben: opts.ben ?? [b32(), b32(), b32()] };
  if (opts.zeroSecretRole === 'organizer') sk.org = ZERO32;
  if (opts.zeroSecretRole === 'admin') sk.admin = ZERO32;
  if (opts.zeroSecretRole === 'reviewer') sk.r[1] = ZERO32;
  if (opts.zeroSecretRole === 'beneficiary') sk.ben[2] = ZERO32;
  const key = (r: string, s: Uint8Array) => pureCircuits.roleKey(role(`openpalm:${r}`), id, s);
  const sim = await Sim.deploy({
    contract: new Contract(witnesses),
    ledger,
    privateState: createPrivateState(),
    args: [
      id,
      meta,
      color,
      alloc[0] + alloc[1] + alloc[2],
      BigInt(DEADLINE),
      BigInt(opts.reviewDeadline ?? REVIEW_DEADLINE),
      alloc,
      key('organizer', sk.org),
      key('admin', sk.admin),
      sk.r.map((s) => key('reviewer', s)),
      sk.ben.map((s) => key('beneficiary', s)),
    ],
  }) as EscrowSim;
  sim.at(NOW);
  return { sim, id, color, sk, meta, alloc };
}

export async function contribute(w: World, milestone: number, value: bigint, over: Partial<Coin> = {}): Promise<Contribution> {
  const coin: Coin = { nonce: b32(), color: w.color, value, ...over };
  const secret = b32();
  const walletKey = toHex(b32());
  w.sim.privateState = createPrivateState();
  await w.sim.as(walletKey).call('submitContribution', coin, BigInt(milestone), pureCircuits.refundKey(coin.nonce, secret));
  return { coin, secret, milestone, walletKey };
}

/** Fund all three milestones exactly and finalize → FUNDED. */
export async function funded(alloc: [bigint, bigint, bigint] = [t(100), t(100), t(100)]): Promise<World & { c: Contribution[] }> {
  const w = await deploy(alloc);
  const c = [await contribute(w, 0, alloc[0]), await contribute(w, 1, alloc[1]), await contribute(w, 2, alloc[2])];
  await w.sim.call('finalizeFunding');
  expect(w.sim.ledger().status).toBe(CampaignStatus.FUNDED);
  return { ...w, c };
}

// Role switches. Each replaces the whole private state, so a call only ever
// sees the one secret the role is supposed to hold.
export const asOrganizer = (w: World, sk = w.sk.org) => {
  w.sim.privateState = createPrivateState({ organizerSecretKey: sk });
  return w.sim;
};
export const asAdmin = (w: World, sk = w.sk.admin) => {
  w.sim.privateState = createPrivateState({ adminSecretKey: sk });
  return w.sim;
};
export const asReviewer = (w: World, i: number | Uint8Array) => {
  w.sim.privateState = createPrivateState({ reviewerSecretKey: typeof i === 'number' ? w.sk.r[i]! : i });
  return w.sim;
};
export const asBeneficiary = (w: World, i: number | Uint8Array, walletKey = toHex(b32())) => {
  w.sim.privateState = createPrivateState({ beneficiarySecretKey: typeof i === 'number' ? w.sk.ben[i]! : i });
  w.sim.as(walletKey);
  return w.sim;
};
export const asRefunder = (w: World, secrets: Record<string, Uint8Array>, walletKey = toHex(b32())) => {
  w.sim.privateState = createPrivateState({ refundSecrets: secrets });
  w.sim.as(walletKey);
  return w.sim;
};

export const evidence = async (w: World, m: number, hash = b32()) => {
  await asOrganizer(w).call('submitMilestoneEvidence', BigInt(m), hash);
  return hash;
};
export const approveBy = async (w: World, m: number, slots: number[]) => {
  for (const s of slots) await asReviewer(w, s).call('approveMilestone', BigInt(m));
};
export const rejectBy = async (w: World, m: number, slots: number[]) => {
  for (const s of slots) await asReviewer(w, s).call('rejectMilestone', BigInt(m));
};

/**
 * Deterministic, complete serialization of a decoded ledger: every field,
 * every Map/Set/List entry (sorted), bigints and bytes included.
 */
export function snapshot(value: unknown): string {
  const enc = (v: unknown): unknown => {
    if (v instanceof Uint8Array) return `0x${toHex(v)}`;
    if (typeof v === 'bigint') return `${v}n`;
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(enc);
    if (typeof (v as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function') {
      return [...(v as Iterable<unknown>)].map(enc).map((x) => JSON.stringify(x)).sort();
    }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const f = (v as Record<string, unknown>)[k];
      if (typeof f !== 'function') out[k] = enc(f);
    }
    return out;
  };
  return JSON.stringify(enc(value));
}

const privSnapshot = (p: CampaignPrivateState) => snapshot({ ...p, refundSecrets: Object.entries(p.refundSecrets) });

/**
 * Asserts `fn` fails with exactly `message` (the full assert text, matched as
 * `failed assert: <message>`) and that neither public nor private state moved.
 */
export async function rejectsUnchanged(sim: EscrowSim, fn: () => unknown, message: string): Promise<void> {
  const before = snapshot(sim.ledger());
  const privBefore = privSnapshot(sim.privateState);
  const err = await expectRejects(fn);
  expect(err.message).toBe(`failed assert: ${message}`);
  expect(snapshot(sim.ledger())).toBe(before);
  expect(privSnapshot(sim.privateState)).toBe(privBefore);
}
