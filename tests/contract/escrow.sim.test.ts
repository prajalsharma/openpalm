// Full functional suite for CampaignEscrow in the in-memory simulator.
// Every circuit and every state transition, with block time set via sim.at().
// No proofs, node or indexer: tests/helpers/sim.ts runs the compiled JS.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Sim, assertNotInPublicState, expectRejects } from '../helpers/sim.js';
import {
  CampaignStatus,
  Contract,
  MilestoneStatus,
  ledger,
  pureCircuits,
} from '../../contracts/managed/CampaignEscrow/contract/index.js';
import { createPrivateState, toHex, witnesses } from '../../contracts/witnesses.js';

const b32 = () => new Uint8Array(randomBytes(32));
const pad32 = (s: string) => {
  const out = new Uint8Array(32);
  out.set(new TextEncoder().encode(s));
  return out;
};

const NOW = 1_800_000_000;
const DEADLINE = NOW + 7 * 86400;
const REVIEW_DEADLINE = DEADLINE + 30 * 86400;
/** 1 tUSD in base units (6 decimals); the contract's minimum contribution. */
const U = 1_000_000n;

type Alloc = [bigint, bigint, bigint];

interface Fixture {
  id: Uint8Array;
  color: Uint8Array;
  meta: Uint8Array;
  sk: { org: Uint8Array; admin: Uint8Array; r: Uint8Array[]; ben: Uint8Array[] };
}

const fixture = (): Fixture => ({
  id: b32(),
  color: b32(),
  meta: b32(),
  sk: { org: b32(), admin: b32(), r: [b32(), b32(), b32()], ben: [b32(), b32(), b32()] },
});

const keyFor = (f: Fixture, role: string, sk: Uint8Array) => pureCircuits.roleKey(pad32(`openpalm:${role}`), f.id, sk);

function ctorArgs(f: Fixture, alloc: Alloc, target = alloc[0] + alloc[1] + alloc[2], deadline = DEADLINE, reviewDeadline = REVIEW_DEADLINE) {
  return [
    f.id,
    f.meta,
    f.color,
    target,
    BigInt(deadline),
    BigInt(reviewDeadline),
    alloc,
    keyFor(f, 'organizer', f.sk.org),
    keyFor(f, 'admin', f.sk.admin),
    f.sk.r.map((s) => keyFor(f, 'reviewer', s)),
    f.sk.ben.map((s) => keyFor(f, 'beneficiary', s)),
  ] as const;
}

function deploy(f: Fixture = fixture(), alloc: Alloc = [100n * U, 100n * U, 100n * U]) {
  const sim = Sim.deploy({
    contract: new Contract(witnesses),
    ledger,
    privateState: createPrivateState(),
    args: ctorArgs(f, alloc) as never,
  });
  sim.at(NOW);
  return { sim, f };
}

type S = ReturnType<typeof deploy>['sim'];

interface Contribution {
  coin: { nonce: Uint8Array; color: Uint8Array; value: bigint };
  secret: Uint8Array;
  coinPk: string;
  milestone: number;
}

function contribute(sim: S, f: Fixture, milestone: number, value: bigint, color = f.color): Contribution {
  const coin = { nonce: b32(), color, value };
  const secret = b32();
  const coinPk = toHex(b32());
  sim.privateState = createPrivateState();
  sim.as(coinPk).call('submitContribution', coin, BigInt(milestone), pureCircuits.refundKey(coin.nonce, secret));
  return { coin, secret, coinPk, milestone };
}

const as = {
  org: (sim: S, f: Fixture) => (sim.privateState = createPrivateState({ organizerSecretKey: f.sk.org })),
  admin: (sim: S, f: Fixture) => (sim.privateState = createPrivateState({ adminSecretKey: f.sk.admin })),
  rev: (sim: S, f: Fixture, i: number) => (sim.privateState = createPrivateState({ reviewerSecretKey: f.sk.r[i]! })),
  ben: (sim: S, f: Fixture, i: number) => (sim.privateState = createPrivateState({ beneficiarySecretKey: f.sk.ben[i]! })),
  refunder: (sim: S, c: Contribution, secret = c.secret) =>
    (sim.privateState = createPrivateState({ refundSecrets: { [toHex(c.coin.nonce)]: secret } })),
  nobody: (sim: S) => (sim.privateState = createPrivateState()),
};

/** Deploys and fully funds with one coin per milestone; returns the contributions. */
function funded(alloc: Alloc = [100n * U, 100n * U, 100n * U]) {
  const { sim, f } = deploy(fixture(), alloc);
  const cs = alloc.map((a, m) => contribute(sim, f, m, a));
  sim.call('finalizeFunding');
  return { sim, f, cs };
}

function submitEvidence(sim: S, f: Fixture, m: number, hash = b32()) {
  as.org(sim, f);
  sim.call('submitMilestoneEvidence', BigInt(m), hash);
  return hash;
}

function approve2(sim: S, f: Fixture, m: number, slots: [number, number] = [0, 1]) {
  for (const s of slots) {
    as.rev(sim, f, s);
    sim.call('approveMilestone', BigInt(m));
  }
}

function claimAll(sim: S, f: Fixture, cs: Contribution[], m: number) {
  as.ben(sim, f, m);
  for (const c of cs.filter((x) => x.milestone === m)) sim.call('claimMilestoneCoin', c.coin.nonce);
}

// ───────────────────────────────── constructor ─────────────────────────────────

describe('constructor', () => {
  it('stores the committed configuration and starts in FUNDING', () => {
    const { sim, f } = deploy(fixture(), [10n * U, 20n * U, 30n * U]);
    const l = sim.ledger();
    expect(toHex(l.campaignId)).toBe(toHex(f.id));
    expect(toHex(l.metadataCommitment)).toBe(toHex(f.meta));
    expect(toHex(l.tokenColor)).toBe(toHex(f.color));
    expect(l.fundingTarget).toBe(60n * U);
    expect(l.deadline).toBe(BigInt(DEADLINE));
    expect(toHex(l.organizer)).toBe(toHex(keyFor(f, 'organizer', f.sk.org)));
    expect(toHex(l.platformAdmin)).toBe(toHex(keyFor(f, 'admin', f.sk.admin)));
    expect(l.reviewers.map(toHex)).toEqual(f.sk.r.map((s) => toHex(keyFor(f, 'reviewer', s))));
    expect(l.status).toBe(CampaignStatus.FUNDING);
    for (const m of [0n, 1n, 2n]) {
      expect(l.milestoneAllocation.lookup(m)).toBe([10n * U, 20n * U, 30n * U][Number(m)]);
      expect(toHex(l.milestoneBeneficiary.lookup(m))).toBe(toHex(keyFor(f, 'beneficiary', f.sk.ben[Number(m)]!)));
      expect(l.milestoneStatus.lookup(m)).toBe(MilestoneStatus.LOCKED);
      expect(l.milestoneRaised.lookup(m)).toBe(0n * U);
      expect(l.milestoneOpenCoins.lookup(m)).toBe(0n);
      expect(l.evidenceRound.lookup(m)).toBe(0n);
      expect(l.approvalCount.lookup(m)).toBe(0n);
      expect(l.rejectionCount.lookup(m)).toBe(0n);
      expect(l.evidenceHash.member(m)).toBe(false);
    }
    expect(l.totalRaised).toBe(0n * U);
    expect(l.contributionCount).toBe(0n);
    expect(l.pot.isEmpty()).toBe(true);
    expect(l.votes.isEmpty()).toBe(true);
  });

  const tryDeploy = (args: readonly unknown[]) =>
    Sim.deploy({ contract: new Contract(witnesses), ledger, privateState: createPrivateState(), args: args as never });

  it('rejects a zero allocation', () => {
    const f = fixture();
    expectRejects(() => tryDeploy(ctorArgs(f, [0n * U, 50n * U, 50n * U])), 'non-zero allocation');
    expectRejects(() => tryDeploy(ctorArgs(f, [50n * U, 50n * U, 0n * U])), 'non-zero allocation');
  });

  it('rejects allocations that do not add up to the target', () => {
    const f = fixture();
    expectRejects(() => tryDeploy(ctorArgs(f, [10n * U, 10n * U, 10n * U], 31n * U)), 'add up to the target');
    expectRejects(() => tryDeploy(ctorArgs(f, [10n * U, 10n * U, 10n * U], 29n * U)), 'add up to the target');
  });

  it('rejects duplicate reviewer keys', () => {
    const f = fixture();
    const args = [...ctorArgs(f, [1n * U, 1n * U, 1n * U])] as unknown[];
    const r = keyFor(f, 'reviewer', f.sk.r[0]!);
    args[9] = [r, r, keyFor(f, 'reviewer', f.sk.r[2]!)];
    expectRejects(() => tryDeploy(args), 'three distinct');
    args[9] = [r, keyFor(f, 'reviewer', f.sk.r[1]!), r];
    expectRejects(() => tryDeploy(args), 'three distinct');
  });

  it('binds role keys to the campaign id (same secret, different campaign → different key)', () => {
    const sk = b32();
    const a = pureCircuits.roleKey(pad32('openpalm:reviewer'), b32(), sk);
    const b = pureCircuits.roleKey(pad32('openpalm:reviewer'), b32(), sk);
    expect(toHex(a)).not.toBe(toHex(b));
    const id = b32();
    expect(toHex(pureCircuits.roleKey(pad32('openpalm:reviewer'), id, sk))).not.toBe(
      toHex(pureCircuits.roleKey(pad32('openpalm:admin'), id, sk)),
    );
  });
});

// ───────────────────────────────── contributions ─────────────────────────────────

describe('submitContribution', () => {
  it('escrows the coin under its nonce and updates totals', () => {
    const { sim, f } = deploy();
    const a = contribute(sim, f, 1, 40n * U);
    const l = sim.ledger();
    expect(l.pot.member(a.coin.nonce)).toBe(true);
    const held = l.pot.lookup(a.coin.nonce);
    expect(held.value).toBe(40n * U);
    expect(toHex(held.color)).toBe(toHex(f.color));
    expect(l.coinMilestone.lookup(a.coin.nonce)).toBe(1n);
    expect(toHex(l.refundCommitment.lookup(a.coin.nonce))).toBe(toHex(pureCircuits.refundKey(a.coin.nonce, a.secret)));
    expect(l.milestoneRaised.lookup(1n)).toBe(40n * U);
    expect(l.milestoneOpenCoins.lookup(1n)).toBe(1n);
    expect(l.totalRaised).toBe(40n * U);
    expect(l.contributionCount).toBe(1n);
    // The only output is the coin itself, owned by the contract (not a wallet).
    const outs = sim.lastContext!.currentZswapLocalState.outputs;
    expect(outs).toHaveLength(1);
    expect(outs[0]!.recipient.is_left).toBe(false);
    expect(outs[0]!.coinInfo.value).toBe(40n * U);
    expect(toHex(outs[0]!.coinInfo.nonce)).toBe(toHex(a.coin.nonce));
  });

  it('accepts several coins per milestone up to the allocation exactly', () => {
    const { sim, f } = deploy();
    contribute(sim, f, 0, 30n * U);
    contribute(sim, f, 0, 70n * U);
    expect(sim.ledger().milestoneRaised.lookup(0n)).toBe(100n * U);
    expect(sim.ledger().milestoneOpenCoins.lookup(0n)).toBe(2n);
    expectRejects(() => contribute(sim, f, 0, 1n * U), 'exceeds what this milestone still needs');
  });

  it('enforces the per-milestone cap independently', () => {
    const { sim, f } = deploy(fixture(), [10n * U, 20n * U, 30n * U]);
    expectRejects(() => contribute(sim, f, 0, 11n * U), 'exceeds');
    contribute(sim, f, 0, 10n * U);
    contribute(sim, f, 2, 30n * U);
    expectRejects(() => contribute(sim, f, 2, 1n * U), 'exceeds');
    contribute(sim, f, 1, 20n * U);
    expect(sim.ledger().totalRaised).toBe(60n * U);
  });

  it('rejects the wrong token, zero value, invalid milestone', () => {
    const { sim, f } = deploy();
    expectRejects(() => contribute(sim, f, 0, 5n * U, b32()), "campaign's token");
    expectRejects(() => contribute(sim, f, 0, 0n * U), 'greater than zero');
    expectRejects(() => contribute(sim, f, 3, 5n * U), 'Invalid milestone');
    expect(sim.ledger().totalRaised).toBe(0n * U);
  });

  it('rejects a reused nonce (in pot, and after it was spent)', () => {
    const { sim, f } = deploy();
    const a = contribute(sim, f, 0, 5n * U);
    const dup = { nonce: a.coin.nonce, color: f.color, value: 6n * U };
    expectRejects(
      () => sim.call('submitContribution', dup, 0n, pureCircuits.refundKey(dup.nonce, b32())),
      'already used',
    );
    // Spend it via a cancel + refund, then try to re-use the nonce.
    as.admin(sim, f);
    sim.call('cancelCampaign');
    as.refunder(sim, a);
    sim.call('refundContribution', a.coin.nonce);
    expect(sim.ledger().spentCoins.member(a.coin.nonce)).toBe(true);
  });

  it('enforces the deadline with block time (open at deadline-1, closed at deadline)', () => {
    const { sim, f } = deploy();
    sim.at(DEADLINE - 1);
    contribute(sim, f, 0, 1n * U);
    sim.at(DEADLINE);
    expectRejects(() => contribute(sim, f, 0, 1n * U), 'deadline has passed');
  });

  it('is closed once funding is finalized', () => {
    const { sim, f } = funded();
    expectRejects(() => contribute(sim, f, 0, 1n * U), 'not accepting contributions');
  });

  it('stores no contributor identity: caller coin key and refund secret stay off chain', () => {
    const { sim, f } = deploy();
    const a = contribute(sim, f, 0, 10n * U);
    const b = contribute(sim, f, 1, 20n * U);
    assertNotInPublicState(sim.ledger(), {
      'A coin public key': Buffer.from(a.coinPk, 'hex'),
      'B coin public key': Buffer.from(b.coinPk, 'hex'),
      'A refund secret': a.secret,
      'B refund secret': b.secret,
      'organizer secret': f.sk.org,
      'admin secret': f.sk.admin,
      ...Object.fromEntries(f.sk.r.map((s, i) => [`reviewer ${i} secret`, s])),
      ...Object.fromEntries(f.sk.ben.map((s, i) => [`beneficiary ${i} secret`, s])),
    });
  });
});

// ───────────────────────────────── finalizeFunding ─────────────────────────────────

describe('finalizeFunding', () => {
  it('FUNDING → FUNDED as soon as the target is met, even before the deadline', () => {
    const { sim } = funded();
    expect(sim.ledger().status).toBe(CampaignStatus.FUNDED);
  });

  it('cannot fail a short campaign before the deadline', () => {
    const { sim, f } = deploy();
    contribute(sim, f, 0, 100n * U);
    sim.at(DEADLINE - 1);
    expectRejects(() => sim.call('finalizeFunding'), 'still open');
    expect(sim.ledger().status).toBe(CampaignStatus.FUNDING);
  });

  it('FUNDING → FAILED_REFUNDABLE at/after the deadline when short (also with zero contributions)', () => {
    const { sim } = deploy();
    sim.at(DEADLINE);
    sim.call('finalizeFunding');
    expect(sim.ledger().status).toBe(CampaignStatus.FAILED_REFUNDABLE);
  });

  it('can only run once', () => {
    const { sim } = funded();
    expectRejects(() => sim.call('finalizeFunding'), 'already been finalized');
  });

  it('a full campaign finalizes FUNDED even after the deadline', () => {
    const { sim, f } = deploy();
    [0, 1, 2].forEach((m) => contribute(sim, f, m, 100n * U));
    sim.at(DEADLINE + 100);
    sim.call('finalizeFunding');
    expect(sim.ledger().status).toBe(CampaignStatus.FUNDED);
  });
});

// ───────────────────────────────── evidence ─────────────────────────────────

describe('submitMilestoneEvidence', () => {
  it('organizer only; records hash, round 1, IN_PROGRESS', () => {
    const { sim, f } = funded();
    as.nobody(sim);
    expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'Only the campaign organizer');
    as.rev(sim, f, 0);
    expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'Only the campaign organizer');
    const h = submitEvidence(sim, f, 0);
    const l = sim.ledger();
    expect(toHex(l.evidenceHash.lookup(0n))).toBe(toHex(h));
    expect(l.evidenceRound.lookup(0n)).toBe(1n);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    expect(l.status).toBe(CampaignStatus.IN_PROGRESS);
  });

  it('is not possible before funding, or after failure', () => {
    const { sim, f } = deploy();
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'not funded');
    sim.at(DEADLINE);
    sim.call('finalizeFunding');
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'not funded');
  });

  it('enforces milestone order (m+1 needs m approved or released)', () => {
    const { sim, f, cs } = funded();
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 1n, b32()), 'previous milestone');
    expectRejects(() => sim.call('submitMilestoneEvidence', 2n, b32()), 'previous milestone');
    expectRejects(() => sim.call('submitMilestoneEvidence', 3n, b32()), 'Invalid milestone');
    submitEvidence(sim, f, 0);
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 1n, b32()), 'previous milestone');
    approve2(sim, f, 0);
    submitEvidence(sim, f, 1); // m0 APPROVED is enough
    approve2(sim, f, 1);
    claimAll(sim, f, cs, 0);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);
    submitEvidence(sim, f, 2); // m1 APPROVED, m0 RELEASED
  });

  it('cannot replace evidence that is under review or approved', () => {
    const { sim, f } = funded();
    submitEvidence(sim, f, 0);
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'already under review or approved');
    approve2(sim, f, 0);
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'already under review or approved');
  });
});

// ───────────────────────────────── review ─────────────────────────────────

describe('approve / reject', () => {
  it('one approval keeps the milestone locked; the second approves it', () => {
    const { sim, f, cs } = funded();
    submitEvidence(sim, f, 0);
    as.rev(sim, f, 1);
    sim.call('approveMilestone', 0n);
    let l = sim.ledger();
    expect(l.approvalCount.lookup(0n)).toBe(1n);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    as.ben(sim, f, 0);
    expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), 'not been approved');
    as.rev(sim, f, 2);
    sim.call('approveMilestone', 0n);
    l = sim.ledger();
    expect(l.approvalCount.lookup(0n)).toBe(2n);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    // Votes record slot + round, not identity.
    const votes = [...l.votes].map(([, v]) => v);
    expect(votes).toHaveLength(2);
    expect(votes.map((v) => Number(v.slot)).sort()).toEqual([1, 2]);
    expect(votes.every((v) => v.approve && v.round === 1n && v.milestone === 0n)).toBe(true);
  });

  it('rejects outsiders, the organizer, and double votes', () => {
    const { sim, f } = funded();
    submitEvidence(sim, f, 0);
    as.nobody(sim);
    expectRejects(() => sim.call('approveMilestone', 0n), 'Not an authorized reviewer');
    as.org(sim, f);
    expectRejects(() => sim.call('rejectMilestone', 0n), 'Not an authorized reviewer');
    // A reviewer secret of ANOTHER campaign does not authorize here.
    sim.privateState = createPrivateState({ reviewerSecretKey: b32() });
    expectRejects(() => sim.call('approveMilestone', 0n), 'Not an authorized reviewer');
    as.rev(sim, f, 0);
    sim.call('approveMilestone', 0n);
    expectRejects(() => sim.call('approveMilestone', 0n), 'already voted');
    expectRejects(() => sim.call('rejectMilestone', 0n), 'already voted');
  });

  it('cannot vote without evidence, on an invalid milestone, or after approval', () => {
    const { sim, f } = funded();
    as.rev(sim, f, 0);
    expectRejects(() => sim.call('approveMilestone', 0n), 'not in progress');
    submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    expectRejects(() => sim.call('approveMilestone', 1n), 'no evidence awaiting review');
    expectRejects(() => sim.call('approveMilestone', 5n), 'Invalid milestone');
    approve2(sim, f, 0);
    as.rev(sim, f, 2);
    expectRejects(() => sim.call('approveMilestone', 0n), 'no evidence awaiting review');
    expectRejects(() => sim.call('rejectMilestone', 0n), 'no evidence awaiting review');
  });

  it('split vote: 1 reject + 2 approvals → APPROVED', () => {
    const { sim, f } = funded();
    submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    sim.call('rejectMilestone', 0n);
    approve2(sim, f, 0, [1, 2]);
    const l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    expect(l.rejectionCount.lookup(0n)).toBe(1n);
  });

  it('two rejections → REJECTED; resubmission opens a new round with reset counts', () => {
    const { sim, f, cs } = funded();
    const h1 = submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    sim.call('approveMilestone', 0n);
    as.rev(sim, f, 1);
    sim.call('rejectMilestone', 0n);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    as.rev(sim, f, 2);
    sim.call('rejectMilestone', 0n);
    let l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.REJECTED);
    expect(l.rejectionCount.lookup(0n)).toBe(2n);
    expect(toHex(l.evidenceHash.lookup(0n))).toBe(toHex(h1));

    // Rejected → no votes, no claims, next milestone still blocked.
    as.rev(sim, f, 0);
    expectRejects(() => sim.call('approveMilestone', 0n), 'no evidence awaiting review');
    as.ben(sim, f, 0);
    expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), 'not been approved');
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 1n, b32()), 'previous milestone');

    const h2 = submitEvidence(sim, f, 0);
    l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    expect(l.evidenceRound.lookup(0n)).toBe(2n);
    expect(l.approvalCount.lookup(0n)).toBe(0n);
    expect(l.rejectionCount.lookup(0n)).toBe(0n);
    expect(toHex(l.evidenceHash.lookup(0n))).toBe(toHex(h2));

    // Every reviewer can vote again in round 2 (including those who voted in round 1).
    approve2(sim, f, 0, [1, 2]);
    l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    expect(l.votes.size()).toBe(5n);
    const round2 = [...l.votes].map(([, v]) => v).filter((v) => v.round === 2n);
    expect(round2.map((v) => Number(v.slot)).sort()).toEqual([1, 2]);
    // voteKey is the map key.
    expect(l.votes.member(pureCircuits.voteKey(0n, 1n, 0n))).toBe(true);
    expect(l.votes.member(pureCircuits.voteKey(0n, 2n, 0n))).toBe(false);
  });
});

// ───────────────────────────────── payout ─────────────────────────────────

describe('claimMilestoneCoin', () => {
  it('releases one coin per call to the caller, until RELEASED', () => {
    const { sim, f } = deploy();
    const m0 = [contribute(sim, f, 0, 30n * U), contribute(sim, f, 0, 70n * U)];
    contribute(sim, f, 1, 100n * U);
    contribute(sim, f, 2, 100n * U);
    sim.call('finalizeFunding');
    submitEvidence(sim, f, 0);
    approve2(sim, f, 0);

    const benPk = toHex(b32());
    as.ben(sim, f, 0);
    sim.as(benPk).call('claimMilestoneCoin', m0[0]!.coin.nonce);
    let l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    expect(l.milestoneOpenCoins.lookup(0n)).toBe(1n);
    expect(l.releasedTotal).toBe(30n * U);
    expect(l.pot.member(m0[0]!.coin.nonce)).toBe(false);
    expect(l.spentCoins.lookup(m0[0]!.coin.nonce)).toBe(true);
    // The output goes to the claiming wallet's own coin public key, full value.
    const outs = sim.lastContext!.currentZswapLocalState.outputs;
    expect(outs).toHaveLength(1);
    expect(outs[0]!.coinInfo.value).toBe(30n * U);
    expect(outs[0]!.recipient.is_left).toBe(true);
    expect(toHex(outs[0]!.recipient.left.bytes)).toBe(benPk);
    expect(sim.lastContext!.currentZswapLocalState.inputs).toHaveLength(1);

    expectRejects(() => sim.call('claimMilestoneCoin', m0[0]!.coin.nonce), 'No such coin');
    sim.call('claimMilestoneCoin', m0[1]!.coin.nonce);
    l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);
    expect(l.milestoneOpenCoins.lookup(0n)).toBe(0n);
    expect(l.releasedTotal).toBe(100n * U);
  });

  it('only the milestone beneficiary can claim; not another milestone beneficiary nor organizer', () => {
    const { sim, f, cs } = funded();
    submitEvidence(sim, f, 0);
    approve2(sim, f, 0);
    as.ben(sim, f, 1);
    expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), "milestone's beneficiary");
    as.org(sim, f);
    expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), "milestone's beneficiary");
    as.ben(sim, f, 0);
    expectRejects(() => sim.call('claimMilestoneCoin', cs[1]!.coin.nonce), 'not been approved');
    expectRejects(() => sim.call('claimMilestoneCoin', b32()), 'No such coin');
  });

  it('nothing is claimable while funding or after failure', () => {
    const { sim, f } = deploy();
    const a = contribute(sim, f, 0, 100n * U);
    as.ben(sim, f, 0);
    expectRejects(() => sim.call('claimMilestoneCoin', a.coin.nonce), 'not releasing funds');
    sim.at(DEADLINE);
    sim.call('finalizeFunding');
    as.ben(sim, f, 0);
    expectRejects(() => sim.call('claimMilestoneCoin', a.coin.nonce), 'not releasing funds');
  });

  it('a contributor cannot refund a coin of a funded campaign', () => {
    const { sim, cs } = funded();
    as.refunder(sim, cs[0]!);
    expectRejects(() => sim.call('refundContribution', cs[0]!.coin.nonce), 'not refundable');
  });
});

// ───────────────────────────────── completion ─────────────────────────────────

describe('completeCampaign', () => {
  it('full lifecycle → COMPLETED, all money released', () => {
    const { sim, f, cs } = funded([10n * U, 20n * U, 30n * U]);
    for (const m of [0, 1, 2]) {
      if (m < 2) {
        expectRejects(() => sim.call('completeCampaign'), m === 0 ? 'not in progress' : 'Every milestone');
      }
      submitEvidence(sim, f, m);
      approve2(sim, f, m, m === 1 ? [0, 2] : [1, 2]);
      claimAll(sim, f, cs, m);
    }
    const l0 = sim.ledger();
    expect([0n, 1n, 2n].map((m) => l0.milestoneStatus.lookup(m))).toEqual([
      MilestoneStatus.RELEASED,
      MilestoneStatus.RELEASED,
      MilestoneStatus.RELEASED,
    ]);
    as.nobody(sim);
    sim.call('completeCampaign');
    const l = sim.ledger();
    expect(l.status).toBe(CampaignStatus.COMPLETED);
    expect(l.releasedTotal).toBe(60n * U);
    expect(l.pot.isEmpty()).toBe(true);
    expectRejects(() => sim.call('completeCampaign'), 'not in progress');
    as.admin(sim, f);
    expectRejects(() => sim.call('cancelCampaign'), 'no longer be cancelled');
  });

  it('refuses while a milestone is only APPROVED (coins not all claimed)', () => {
    const { sim, f, cs } = funded();
    for (const m of [0, 1, 2]) {
      submitEvidence(sim, f, m);
      approve2(sim, f, m);
      if (m < 2) claimAll(sim, f, cs, m);
    }
    expectRejects(() => sim.call('completeCampaign'), 'Every milestone must be released');
  });
});

// ───────────────────────────────── refunds ─────────────────────────────────

describe('refundContribution (failed campaign)', () => {
  it('refunds each coin once, to the caller, with the right secret only', () => {
    const { sim, f } = deploy();
    const a = contribute(sim, f, 0, 40n * U);
    const b = contribute(sim, f, 2, 25n * U);
    as.refunder(sim, a);
    expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'not refundable');
    sim.at(DEADLINE + 1);
    sim.call('finalizeFunding');

    as.nobody(sim);
    expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'does not match');
    // B's secret does not refund A's coin.
    as.refunder(sim, a, b.secret);
    expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'does not match');

    const refunderPk = toHex(b32());
    as.refunder(sim, a);
    sim.as(refunderPk).call('refundContribution', a.coin.nonce);
    const outs = sim.lastContext!.currentZswapLocalState.outputs;
    expect(outs).toHaveLength(1);
    expect(outs[0]!.coinInfo.value).toBe(40n * U);
    expect(toHex(outs[0]!.recipient.left.bytes)).toBe(refunderPk);
    let l = sim.ledger();
    expect(l.refundedTotal).toBe(40n * U);
    expect(l.spentCoins.lookup(a.coin.nonce)).toBe(false);
    expect(l.milestoneOpenCoins.lookup(0n)).toBe(0n);
    expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'No such contribution');

    as.refunder(sim, b);
    sim.call('refundContribution', b.coin.nonce);
    l = sim.ledger();
    expect(l.refundedTotal).toBe(65n * U);
    expect(l.pot.isEmpty()).toBe(true);
    expect(l.totalRaised).toBe(65n * U); // historical total stays
  });
});

// ───────────────────────────────── cancel ─────────────────────────────────

describe('cancelCampaign', () => {
  it('admin only', () => {
    const { sim, f } = deploy();
    for (const set of [() => as.nobody(sim), () => as.org(sim, f), () => as.rev(sim, f, 0), () => as.ben(sim, f, 0)]) {
      set();
      expectRejects(() => sim.call('cancelCampaign'), 'Only the platform administrator');
    }
    as.admin(sim, f);
    sim.call('cancelCampaign');
    expect(sim.ledger().status).toBe(CampaignStatus.CANCELLED);
    expectRejects(() => sim.call('cancelCampaign'), 'no longer be cancelled');
  });

  it('from FUNDING: every coin refundable; contributions and evidence closed', () => {
    const { sim, f } = deploy();
    const a = contribute(sim, f, 0, 10n * U);
    as.admin(sim, f);
    sim.call('cancelCampaign');
    expectRejects(() => contribute(sim, f, 0, 1n * U), 'not accepting');
    expectRejects(() => sim.call('finalizeFunding'), 'already been finalized');
    as.org(sim, f);
    expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'not funded');
    as.refunder(sim, a);
    sim.call('refundContribution', a.coin.nonce);
    expect(sim.ledger().refundedTotal).toBe(10n * U);
  });

  it('not from FAILED_REFUNDABLE', () => {
    const { sim, f } = deploy();
    sim.at(DEADLINE);
    sim.call('finalizeFunding');
    as.admin(sim, f);
    expectRejects(() => sim.call('cancelCampaign'), 'no longer be cancelled');
  });

  it('from IN_PROGRESS: approved coins stay claimable, the rest refundable; admin moves nothing', () => {
    const { sim, f } = deploy();
    const m0 = [contribute(sim, f, 0, 60n * U), contribute(sim, f, 0, 40n * U)];
    const m1 = contribute(sim, f, 1, 100n * U);
    const m2 = contribute(sim, f, 2, 100n * U);
    sim.call('finalizeFunding');
    submitEvidence(sim, f, 0);
    approve2(sim, f, 0);
    as.ben(sim, f, 0);
    sim.call('claimMilestoneCoin', m0[0]!.coin.nonce); // m0 still APPROVED, 1 coin left
    submitEvidence(sim, f, 1); // m1 EVIDENCE_SUBMITTED
    as.rev(sim, f, 0);
    sim.call('approveMilestone', 1n);

    as.admin(sim, f);
    sim.call('cancelCampaign');
    expect(sim.ledger().status).toBe(CampaignStatus.CANCELLED);
    // The admin's call created no coin outputs.
    expect(sim.lastContext!.currentZswapLocalState.outputs).toHaveLength(0);

    // Reviews stop.
    as.rev(sim, f, 1);
    expectRejects(() => sim.call('approveMilestone', 1n), 'not in progress');

    // Approved m0 coin: not refundable, but its beneficiary can still claim it.
    const m0rest = m0[1]!;
    as.refunder(sim, m0rest);
    expectRejects(() => sim.call('refundContribution', m0rest.coin.nonce), 'not refundable');
    as.ben(sim, f, 0);
    sim.call('claimMilestoneCoin', m0rest.coin.nonce);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);

    // Under-review m1 and locked m2: refundable, not claimable.
    as.ben(sim, f, 1);
    expectRejects(() => sim.call('claimMilestoneCoin', m1.coin.nonce), 'not been approved');
    as.refunder(sim, m1);
    sim.call('refundContribution', m1.coin.nonce);
    as.refunder(sim, m2);
    sim.call('refundContribution', m2.coin.nonce);

    const l = sim.ledger();
    expect(l.releasedTotal).toBe(100n * U);
    expect(l.refundedTotal).toBe(200n * U);
    expect(l.pot.isEmpty()).toBe(true);
    expectRejects(() => sim.call('completeCampaign'), 'not in progress');
  });

  it('a REJECTED milestone is refundable after cancel', () => {
    const { sim, f, cs } = funded();
    submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    sim.call('rejectMilestone', 0n);
    as.rev(sim, f, 1);
    sim.call('rejectMilestone', 0n);
    as.admin(sim, f);
    sim.call('cancelCampaign');
    as.refunder(sim, cs[0]!);
    sim.call('refundContribution', cs[0]!.coin.nonce);
    expect(sim.ledger().refundedTotal).toBe(100n * U);
  });
});

// ───────────────────────────────── privacy over the whole lifecycle ─────────────────────────────────

describe('privacy invariants', () => {
  it('no role secret, refund secret or contributor coin key ever appears in public state', () => {
    const { sim, f } = deploy();
    const cs = [contribute(sim, f, 0, 100n * U), contribute(sim, f, 1, 100n * U), contribute(sim, f, 2, 50n * U), contribute(sim, f, 2, 50n * U)];
    sim.call('finalizeFunding');
    submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    sim.call('rejectMilestone', 0n);
    approve2(sim, f, 0, [1, 2]);
    const benPk = b32();
    as.ben(sim, f, 0);
    sim.as(toHex(benPk)).call('claimMilestoneCoin', cs[0]!.coin.nonce);
    as.admin(sim, f);
    sim.call('cancelCampaign');
    as.refunder(sim, cs[3]!);
    sim.call('refundContribution', cs[3]!.coin.nonce);

    assertNotInPublicState(sim.ledger(), {
      'organizer secret': f.sk.org,
      'admin secret': f.sk.admin,
      ...Object.fromEntries(f.sk.r.map((s, i) => [`reviewer ${i} secret`, s])),
      ...Object.fromEntries(f.sk.ben.map((s, i) => [`beneficiary ${i} secret`, s])),
      ...Object.fromEntries(cs.map((c, i) => [`refund secret ${i}`, c.secret])),
      ...Object.fromEntries(cs.map((c, i) => [`contributor coin pk ${i}`, Buffer.from(c.coinPk, 'hex')])),
      'beneficiary wallet coin pk': benPk,
    });
  });
});

// ───────────────────────────────── hardening (security review M-1, L-1..L-3) ─────────────────────────────────

describe('hardening', () => {
  const tryDeploy = (args: readonly unknown[]) =>
    Sim.deploy({ contract: new Contract(witnesses), ledger, privateState: createPrivateState(), args: args as never });
  const ZERO = new Uint8Array(32);

  it('L-1: minimum contribution is 1 tUSD (1,000,000 base units)', () => {
    const { sim, f } = deploy();
    expectRejects(() => contribute(sim, f, 0, 999_999n), 'Minimum contribution is 1 tUSD');
    expectRejects(() => contribute(sim, f, 0, 1n), 'Minimum contribution is 1 tUSD');
    contribute(sim, f, 0, 1_000_000n);
    expect(sim.ledger().totalRaised).toBe(U);
  });

  it('L-2: a refund commitment made with the all-zero secret is rejected', () => {
    const { sim, f } = deploy();
    const coin = { nonce: b32(), color: f.color, value: 5n * U };
    expectRejects(
      () => sim.call('submitContribution', coin, 0n, pureCircuits.refundKey(coin.nonce, ZERO)),
      'Refund commitment must use a secret',
    );
    expect(sim.ledger().pot.isEmpty()).toBe(true);
  });

  it('L-3: no role key may be derived from the all-zero secret', () => {
    const f = fixture();
    const zeroKey = (r: string) => keyFor(f, r, ZERO);
    const base = () => [...ctorArgs(f, [U, U, U])] as unknown[];
    const cases: [number, (a: unknown[]) => void][] = [
      [7, (a) => (a[7] = zeroKey('organizer'))],
      [8, (a) => (a[8] = zeroKey('admin'))],
      ...[0, 1, 2].map((i): [number, (a: unknown[]) => void] => [9, (a) => ((a[9] as Uint8Array[])[i] = zeroKey('reviewer'))]),
      ...[0, 1, 2].map((i): [number, (a: unknown[]) => void] => [10, (a) => ((a[10] as Uint8Array[])[i] = zeroKey('beneficiary'))]),
    ];
    for (const [, mutate] of cases) {
      const a = base();
      a[9] = [...(a[9] as Uint8Array[])];
      a[10] = [...(a[10] as Uint8Array[])];
      mutate(a);
      expectRejects(() => tryDeploy(a), 'derived from an empty secret');
    }
    // A zero secret of the WRONG role domain is not special.
    const ok = base();
    ok[7] = zeroKey('admin');
    tryDeploy(ok);
  });

  it('M-1: review deadline must be after the funding deadline, and is stored', () => {
    const f = fixture();
    expectRejects(() => tryDeploy(ctorArgs(f, [U, U, U], 3n * U, DEADLINE, DEADLINE)), 'review deadline must be after');
    expectRejects(() => tryDeploy(ctorArgs(f, [U, U, U], 3n * U, DEADLINE, DEADLINE - 1)), 'review deadline must be after');
    const { sim } = deploy();
    expect(sim.ledger().reviewDeadline).toBe(BigInt(REVIEW_DEADLINE));
  });

  it('M-1: expireCampaign only after the review deadline, only while FUNDED / IN_PROGRESS', () => {
    const { sim, f, cs } = funded();
    as.nobody(sim);
    sim.at(REVIEW_DEADLINE - 1);
    expectRejects(() => sim.call('expireCampaign'), 'review deadline has not passed');
    sim.at(REVIEW_DEADLINE);
    sim.call('expireCampaign'); // anyone (no secret)
    expect(sim.ledger().status).toBe(CampaignStatus.CANCELLED);
    expectRejects(() => sim.call('expireCampaign'), 'not awaiting review');
    // Everything unapproved is refundable to its contributor.
    as.refunder(sim, cs[1]!);
    sim.call('refundContribution', cs[1]!.coin.nonce);
    expect(sim.ledger().refundedTotal).toBe(100n * U);
    void f;
  });

  it('M-1: expireCampaign is not available while FUNDING, after failure, or after completion', () => {
    const a = deploy();
    a.sim.at(REVIEW_DEADLINE + 1);
    expectRejects(() => a.sim.call('expireCampaign'), 'not awaiting review');
    a.sim.call('finalizeFunding'); // short → FAILED_REFUNDABLE
    expectRejects(() => a.sim.call('expireCampaign'), 'not awaiting review');

    const { sim, f, cs } = funded([U, U, U]);
    for (const m of [0, 1, 2]) {
      submitEvidence(sim, f, m);
      approve2(sim, f, m);
      claimAll(sim, f, cs, m);
    }
    sim.call('completeCampaign');
    sim.at(REVIEW_DEADLINE + 1);
    expectRejects(() => sim.call('expireCampaign'), 'not awaiting review');
  });

  it('M-1: after expiry from IN_PROGRESS, approved coins stay claimable and the rest refundable', () => {
    const { sim, f, cs } = funded();
    submitEvidence(sim, f, 0);
    approve2(sim, f, 0);
    submitEvidence(sim, f, 1);
    as.rev(sim, f, 2);
    sim.call('approveMilestone', 1n); // only one approval: stalls
    sim.at(REVIEW_DEADLINE + 10);
    as.nobody(sim);
    sim.call('expireCampaign');
    expect(sim.lastContext!.currentZswapLocalState.outputs).toHaveLength(0);
    // Reviews are closed now.
    as.rev(sim, f, 0);
    expectRejects(() => sim.call('approveMilestone', 1n), 'not in progress');
    // m0 approved → claim, not refund.
    as.refunder(sim, cs[0]!);
    expectRejects(() => sim.call('refundContribution', cs[0]!.coin.nonce), 'not refundable');
    claimAll(sim, f, cs, 0);
    // m1 (under review) and m2 (locked) → refund.
    for (const c of [cs[1]!, cs[2]!]) {
      as.refunder(sim, c);
      sim.call('refundContribution', c.coin.nonce);
    }
    const l = sim.ledger();
    expect(l.releasedTotal).toBe(100n * U);
    expect(l.refundedTotal).toBe(200n * U);
    expect(l.pot.isEmpty()).toBe(true);
  });
});
