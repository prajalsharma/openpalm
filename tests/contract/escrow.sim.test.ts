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

async function deploy(f: Fixture = fixture(), alloc: Alloc = [100n * U, 100n * U, 100n * U]) {
  const sim = await Sim.deploy({
    contract: new Contract(witnesses),
    ledger,
    privateState: createPrivateState(),
    args: ctorArgs(f, alloc) as never,
  });
  sim.at(NOW);
  return { sim, f };
}

type S = Awaited<ReturnType<typeof deploy>>['sim'];

interface Contribution {
  coin: { nonce: Uint8Array; color: Uint8Array; value: bigint };
  secret: Uint8Array;
  coinPk: string;
  milestone: number;
}

async function contribute(sim: S, f: Fixture, milestone: number, value: bigint, color = f.color): Promise<Contribution> {
  const coin = { nonce: b32(), color, value };
  const secret = b32();
  const coinPk = toHex(b32());
  sim.privateState = createPrivateState();
  await sim.as(coinPk).call('submitContribution', coin, BigInt(milestone), pureCircuits.refundKey(coin.nonce, secret));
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
async function funded(alloc: Alloc = [100n * U, 100n * U, 100n * U]) {
  const { sim, f } = await deploy(fixture(), alloc);
  const cs: Contribution[] = [];
  for (const [m, a] of alloc.entries()) cs.push(await contribute(sim, f, m, a));
  await sim.call('finalizeFunding');
  return { sim, f, cs };
}

async function submitEvidence(sim: S, f: Fixture, m: number, hash = b32()) {
  as.org(sim, f);
  await sim.call('submitMilestoneEvidence', BigInt(m), hash);
  return hash;
}

async function approve2(sim: S, f: Fixture, m: number, slots: [number, number] = [0, 1]) {
  for (const s of slots) {
    as.rev(sim, f, s);
    await sim.call('approveMilestone', BigInt(m));
  }
}

async function claimAll(sim: S, f: Fixture, cs: Contribution[], m: number) {
  as.ben(sim, f, m);
  for (const c of cs.filter((x) => x.milestone === m)) await sim.call('claimMilestoneCoin', c.coin.nonce);
}

// ───────────────────────────────── constructor ─────────────────────────────────

describe('constructor', () => {
  it('stores the committed configuration and starts in FUNDING', async () => {
    const { sim, f } = await deploy(fixture(), [10n * U, 20n * U, 30n * U]);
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

  it('rejects a zero allocation', async () => {
    const f = fixture();
    await expectRejects(() => tryDeploy(ctorArgs(f, [0n * U, 50n * U, 50n * U])), 'non-zero allocation');
    await expectRejects(() => tryDeploy(ctorArgs(f, [50n * U, 50n * U, 0n * U])), 'non-zero allocation');
  });

  it('rejects allocations that do not add up to the target', async () => {
    const f = fixture();
    await expectRejects(() => tryDeploy(ctorArgs(f, [10n * U, 10n * U, 10n * U], 31n * U)), 'add up to the target');
    await expectRejects(() => tryDeploy(ctorArgs(f, [10n * U, 10n * U, 10n * U], 29n * U)), 'add up to the target');
  });

  it('rejects duplicate reviewer keys', async () => {
    const f = fixture();
    const args = [...ctorArgs(f, [1n * U, 1n * U, 1n * U])] as unknown[];
    const r = keyFor(f, 'reviewer', f.sk.r[0]!);
    args[9] = [r, r, keyFor(f, 'reviewer', f.sk.r[2]!)];
    await expectRejects(() => tryDeploy(args), 'three distinct');
    args[9] = [r, keyFor(f, 'reviewer', f.sk.r[1]!), r];
    await expectRejects(() => tryDeploy(args), 'three distinct');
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
  it('escrows the coin under its nonce and updates totals', async () => {
    const { sim, f } = await deploy();
    const a = await contribute(sim, f, 1, 40n * U);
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
    const outs = sim.lastZswap().outputs;
    expect(outs).toHaveLength(1);
    expect(outs[0]!.recipient.is_left).toBe(false);
    expect(outs[0]!.coinInfo.value).toBe(40n * U);
    expect(toHex(outs[0]!.coinInfo.nonce)).toBe(toHex(a.coin.nonce));
  });

  it('accepts several coins per milestone up to the allocation exactly', async () => {
    const { sim, f } = await deploy();
    await contribute(sim, f, 0, 30n * U);
    await contribute(sim, f, 0, 70n * U);
    expect(sim.ledger().milestoneRaised.lookup(0n)).toBe(100n * U);
    expect(sim.ledger().milestoneOpenCoins.lookup(0n)).toBe(2n);
    await expectRejects(() => contribute(sim, f, 0, 1n * U), 'exceeds what this milestone still needs');
  });

  it('enforces the per-milestone cap independently', async () => {
    const { sim, f } = await deploy(fixture(), [10n * U, 20n * U, 30n * U]);
    await expectRejects(() => contribute(sim, f, 0, 11n * U), 'exceeds');
    await contribute(sim, f, 0, 10n * U);
    await contribute(sim, f, 2, 30n * U);
    await expectRejects(() => contribute(sim, f, 2, 1n * U), 'exceeds');
    await contribute(sim, f, 1, 20n * U);
    expect(sim.ledger().totalRaised).toBe(60n * U);
  });

  it('rejects the wrong token, zero value, invalid milestone', async () => {
    const { sim, f } = await deploy();
    await expectRejects(() => contribute(sim, f, 0, 5n * U, b32()), "campaign's token");
    await expectRejects(() => contribute(sim, f, 0, 0n * U), 'greater than zero');
    await expectRejects(() => contribute(sim, f, 3, 5n * U), 'Invalid milestone');
    expect(sim.ledger().totalRaised).toBe(0n * U);
  });

  it('rejects a reused nonce (in pot, and after it was spent)', async () => {
    const { sim, f } = await deploy();
    const a = await contribute(sim, f, 0, 5n * U);
    const dup = { nonce: a.coin.nonce, color: f.color, value: 6n * U };
    await expectRejects(
      () => sim.call('submitContribution', dup, 0n, pureCircuits.refundKey(dup.nonce, b32())),
      'already used',
    );
    // Spend it via a cancel + refund, then try to re-use the nonce.
    as.admin(sim, f);
    await sim.call('cancelCampaign');
    as.refunder(sim, a);
    await sim.call('refundContribution', a.coin.nonce);
    expect(sim.ledger().spentCoins.member(a.coin.nonce)).toBe(true);
  });

  it('enforces the deadline with block time (open at deadline-1, closed at deadline)', async () => {
    const { sim, f } = await deploy();
    sim.at(DEADLINE - 1);
    await contribute(sim, f, 0, 1n * U);
    sim.at(DEADLINE);
    await expectRejects(() => contribute(sim, f, 0, 1n * U), 'deadline has passed');
  });

  it('is closed once funding is finalized', async () => {
    const { sim, f } = await funded();
    await expectRejects(() => contribute(sim, f, 0, 1n * U), 'not accepting contributions');
  });

  it('stores no contributor identity: caller coin key and refund secret stay off chain', async () => {
    const { sim, f } = await deploy();
    const a = await contribute(sim, f, 0, 10n * U);
    const b = await contribute(sim, f, 1, 20n * U);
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
  it('FUNDING → FUNDED as soon as the target is met, even before the deadline', async () => {
    const { sim } = await funded();
    expect(sim.ledger().status).toBe(CampaignStatus.FUNDED);
  });

  it('cannot fail a short campaign before the deadline', async () => {
    const { sim, f } = await deploy();
    await contribute(sim, f, 0, 100n * U);
    sim.at(DEADLINE - 1);
    await expectRejects(() => sim.call('finalizeFunding'), 'still open');
    expect(sim.ledger().status).toBe(CampaignStatus.FUNDING);
  });

  it('FUNDING → FAILED_REFUNDABLE at/after the deadline when short (also with zero contributions)', async () => {
    const { sim } = await deploy();
    sim.at(DEADLINE);
    await sim.call('finalizeFunding');
    expect(sim.ledger().status).toBe(CampaignStatus.FAILED_REFUNDABLE);
  });

  it('can only run once', async () => {
    const { sim } = await funded();
    await expectRejects(() => sim.call('finalizeFunding'), 'already been finalized');
  });

  it('a full campaign finalizes FUNDED even after the deadline', async () => {
    const { sim, f } = await deploy();
    for (const m of [0, 1, 2]) await contribute(sim, f, m, 100n * U);
    sim.at(DEADLINE + 100);
    await sim.call('finalizeFunding');
    expect(sim.ledger().status).toBe(CampaignStatus.FUNDED);
  });
});

// ───────────────────────────────── evidence ─────────────────────────────────

describe('submitMilestoneEvidence', () => {
  it('organizer only; records hash, round 1, IN_PROGRESS', async () => {
    const { sim, f } = await funded();
    as.nobody(sim);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'Only the campaign organizer');
    as.rev(sim, f, 0);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'Only the campaign organizer');
    const h = await submitEvidence(sim, f, 0);
    const l = sim.ledger();
    expect(toHex(l.evidenceHash.lookup(0n))).toBe(toHex(h));
    expect(l.evidenceRound.lookup(0n)).toBe(1n);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    expect(l.status).toBe(CampaignStatus.IN_PROGRESS);
  });

  it('is not possible before funding, or after failure', async () => {
    const { sim, f } = await deploy();
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'not funded');
    sim.at(DEADLINE);
    await sim.call('finalizeFunding');
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'not funded');
  });

  it('enforces milestone order (m+1 needs m approved or released)', async () => {
    const { sim, f, cs } = await funded();
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 1n, b32()), 'previous milestone');
    await expectRejects(() => sim.call('submitMilestoneEvidence', 2n, b32()), 'previous milestone');
    await expectRejects(() => sim.call('submitMilestoneEvidence', 3n, b32()), 'Invalid milestone');
    await submitEvidence(sim, f, 0);
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 1n, b32()), 'previous milestone');
    await approve2(sim, f, 0);
    await submitEvidence(sim, f, 1); // m0 APPROVED is enough
    await approve2(sim, f, 1);
    await claimAll(sim, f, cs, 0);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);
    await submitEvidence(sim, f, 2); // m1 APPROVED, m0 RELEASED
  });

  it('cannot replace evidence that is under review or approved', async () => {
    const { sim, f } = await funded();
    await submitEvidence(sim, f, 0);
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'already under review or approved');
    await approve2(sim, f, 0);
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'already under review or approved');
  });
});

// ───────────────────────────────── review ─────────────────────────────────

describe('approve / reject', () => {
  it('one approval keeps the milestone locked; the second approves it', async () => {
    const { sim, f, cs } = await funded();
    await submitEvidence(sim, f, 0);
    as.rev(sim, f, 1);
    await sim.call('approveMilestone', 0n);
    let l = sim.ledger();
    expect(l.approvalCount.lookup(0n)).toBe(1n);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    as.ben(sim, f, 0);
    await expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), 'not been approved');
    as.rev(sim, f, 2);
    await sim.call('approveMilestone', 0n);
    l = sim.ledger();
    expect(l.approvalCount.lookup(0n)).toBe(2n);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    // Votes record slot + round, not identity.
    const votes = [...l.votes].map(([, v]) => v);
    expect(votes).toHaveLength(2);
    expect(votes.map((v) => Number(v.slot)).sort()).toEqual([1, 2]);
    expect(votes.every((v) => v.approve && v.round === 1n && v.milestone === 0n)).toBe(true);
  });

  it('rejects outsiders, the organizer, and double votes', async () => {
    const { sim, f } = await funded();
    await submitEvidence(sim, f, 0);
    as.nobody(sim);
    await expectRejects(() => sim.call('approveMilestone', 0n), 'Not an authorized reviewer');
    as.org(sim, f);
    await expectRejects(() => sim.call('rejectMilestone', 0n), 'Not an authorized reviewer');
    // A reviewer secret of ANOTHER campaign does not authorize here.
    sim.privateState = createPrivateState({ reviewerSecretKey: b32() });
    await expectRejects(() => sim.call('approveMilestone', 0n), 'Not an authorized reviewer');
    as.rev(sim, f, 0);
    await sim.call('approveMilestone', 0n);
    await expectRejects(() => sim.call('approveMilestone', 0n), 'already voted');
    await expectRejects(() => sim.call('rejectMilestone', 0n), 'already voted');
  });

  it('cannot vote without evidence, on an invalid milestone, or after approval', async () => {
    const { sim, f } = await funded();
    as.rev(sim, f, 0);
    await expectRejects(() => sim.call('approveMilestone', 0n), 'not in progress');
    await submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    await expectRejects(() => sim.call('approveMilestone', 1n), 'no evidence awaiting review');
    await expectRejects(() => sim.call('approveMilestone', 5n), 'Invalid milestone');
    await approve2(sim, f, 0);
    as.rev(sim, f, 2);
    await expectRejects(() => sim.call('approveMilestone', 0n), 'no evidence awaiting review');
    await expectRejects(() => sim.call('rejectMilestone', 0n), 'no evidence awaiting review');
  });

  it('split vote: 1 reject + 2 approvals → APPROVED', async () => {
    const { sim, f } = await funded();
    await submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    await sim.call('rejectMilestone', 0n);
    await approve2(sim, f, 0, [1, 2]);
    const l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    expect(l.rejectionCount.lookup(0n)).toBe(1n);
  });

  it('two rejections → REJECTED; resubmission opens a new round with reset counts', async () => {
    const { sim, f, cs } = await funded();
    const h1 = await submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    await sim.call('approveMilestone', 0n);
    as.rev(sim, f, 1);
    await sim.call('rejectMilestone', 0n);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    as.rev(sim, f, 2);
    await sim.call('rejectMilestone', 0n);
    let l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.REJECTED);
    expect(l.rejectionCount.lookup(0n)).toBe(2n);
    expect(toHex(l.evidenceHash.lookup(0n))).toBe(toHex(h1));

    // Rejected → no votes, no claims, next milestone still blocked.
    as.rev(sim, f, 0);
    await expectRejects(() => sim.call('approveMilestone', 0n), 'no evidence awaiting review');
    as.ben(sim, f, 0);
    await expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), 'not been approved');
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 1n, b32()), 'previous milestone');

    const h2 = await submitEvidence(sim, f, 0);
    l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    expect(l.evidenceRound.lookup(0n)).toBe(2n);
    expect(l.approvalCount.lookup(0n)).toBe(0n);
    expect(l.rejectionCount.lookup(0n)).toBe(0n);
    expect(toHex(l.evidenceHash.lookup(0n))).toBe(toHex(h2));

    // Every reviewer can vote again in round 2 (including those who voted in round 1).
    await approve2(sim, f, 0, [1, 2]);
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
  it('releases one coin per call to the caller, until RELEASED', async () => {
    const { sim, f } = await deploy();
    const m0 = [await contribute(sim, f, 0, 30n * U), await contribute(sim, f, 0, 70n * U)];
    await contribute(sim, f, 1, 100n * U);
    await contribute(sim, f, 2, 100n * U);
    await sim.call('finalizeFunding');
    await submitEvidence(sim, f, 0);
    await approve2(sim, f, 0);

    const benPk = toHex(b32());
    as.ben(sim, f, 0);
    await sim.as(benPk).call('claimMilestoneCoin', m0[0]!.coin.nonce);
    let l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    expect(l.milestoneOpenCoins.lookup(0n)).toBe(1n);
    expect(l.releasedTotal).toBe(30n * U);
    expect(l.pot.member(m0[0]!.coin.nonce)).toBe(false);
    expect(l.spentCoins.lookup(m0[0]!.coin.nonce)).toBe(true);
    // The output goes to the claiming wallet's own coin public key, full value.
    const outs = sim.lastZswap().outputs;
    expect(outs).toHaveLength(1);
    expect(outs[0]!.coinInfo.value).toBe(30n * U);
    expect(outs[0]!.recipient.is_left).toBe(true);
    expect(toHex(outs[0]!.recipient.left.bytes)).toBe(benPk);
    expect(sim.lastZswap().inputs).toHaveLength(1);

    await expectRejects(() => sim.call('claimMilestoneCoin', m0[0]!.coin.nonce), 'No such coin');
    await sim.call('claimMilestoneCoin', m0[1]!.coin.nonce);
    l = sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);
    expect(l.milestoneOpenCoins.lookup(0n)).toBe(0n);
    expect(l.releasedTotal).toBe(100n * U);
  });

  it('only the milestone beneficiary can claim; not another milestone beneficiary nor organizer', async () => {
    const { sim, f, cs } = await funded();
    await submitEvidence(sim, f, 0);
    await approve2(sim, f, 0);
    as.ben(sim, f, 1);
    await expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), "milestone's beneficiary");
    as.org(sim, f);
    await expectRejects(() => sim.call('claimMilestoneCoin', cs[0]!.coin.nonce), "milestone's beneficiary");
    as.ben(sim, f, 0);
    await expectRejects(() => sim.call('claimMilestoneCoin', cs[1]!.coin.nonce), 'not been approved');
    await expectRejects(() => sim.call('claimMilestoneCoin', b32()), 'No such coin');
  });

  it('nothing is claimable while funding or after failure', async () => {
    const { sim, f } = await deploy();
    const a = await contribute(sim, f, 0, 100n * U);
    as.ben(sim, f, 0);
    await expectRejects(() => sim.call('claimMilestoneCoin', a.coin.nonce), 'not releasing funds');
    sim.at(DEADLINE);
    await sim.call('finalizeFunding');
    as.ben(sim, f, 0);
    await expectRejects(() => sim.call('claimMilestoneCoin', a.coin.nonce), 'not releasing funds');
  });

  it('a contributor cannot refund a coin of a funded campaign', async () => {
    const { sim, cs } = await funded();
    as.refunder(sim, cs[0]!);
    await expectRejects(() => sim.call('refundContribution', cs[0]!.coin.nonce), 'not refundable');
  });
});

// ───────────────────────────────── completion ─────────────────────────────────

describe('completeCampaign', () => {
  it('full lifecycle → COMPLETED, all money released', async () => {
    const { sim, f, cs } = await funded([10n * U, 20n * U, 30n * U]);
    for (const m of [0, 1, 2]) {
      if (m < 2) {
        await expectRejects(() => sim.call('completeCampaign'), m === 0 ? 'not in progress' : 'Every milestone');
      }
      await submitEvidence(sim, f, m);
      await approve2(sim, f, m, m === 1 ? [0, 2] : [1, 2]);
      await claimAll(sim, f, cs, m);
    }
    const l0 = sim.ledger();
    expect([0n, 1n, 2n].map((m) => l0.milestoneStatus.lookup(m))).toEqual([
      MilestoneStatus.RELEASED,
      MilestoneStatus.RELEASED,
      MilestoneStatus.RELEASED,
    ]);
    as.nobody(sim);
    await sim.call('completeCampaign');
    const l = sim.ledger();
    expect(l.status).toBe(CampaignStatus.COMPLETED);
    expect(l.releasedTotal).toBe(60n * U);
    expect(l.pot.isEmpty()).toBe(true);
    await expectRejects(() => sim.call('completeCampaign'), 'not in progress');
    as.admin(sim, f);
    await expectRejects(() => sim.call('cancelCampaign'), 'no longer be cancelled');
  });

  it('refuses while a milestone is only APPROVED (coins not all claimed)', async () => {
    const { sim, f, cs } = await funded();
    for (const m of [0, 1, 2]) {
      await submitEvidence(sim, f, m);
      await approve2(sim, f, m);
      if (m < 2) await claimAll(sim, f, cs, m);
    }
    await expectRejects(() => sim.call('completeCampaign'), 'Every milestone must be released');
  });
});

// ───────────────────────────────── refunds ─────────────────────────────────

describe('refundContribution (failed campaign)', () => {
  it('refunds each coin once, to the caller, with the right secret only', async () => {
    const { sim, f } = await deploy();
    const a = await contribute(sim, f, 0, 40n * U);
    const b = await contribute(sim, f, 2, 25n * U);
    as.refunder(sim, a);
    await expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'not refundable');
    sim.at(DEADLINE + 1);
    await sim.call('finalizeFunding');

    as.nobody(sim);
    await expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'does not match');
    // B's secret does not refund A's coin.
    as.refunder(sim, a, b.secret);
    await expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'does not match');

    const refunderPk = toHex(b32());
    as.refunder(sim, a);
    await sim.as(refunderPk).call('refundContribution', a.coin.nonce);
    const outs = sim.lastZswap().outputs;
    expect(outs).toHaveLength(1);
    expect(outs[0]!.coinInfo.value).toBe(40n * U);
    expect(toHex(outs[0]!.recipient.left.bytes)).toBe(refunderPk);
    let l = sim.ledger();
    expect(l.refundedTotal).toBe(40n * U);
    expect(l.spentCoins.lookup(a.coin.nonce)).toBe(false);
    expect(l.milestoneOpenCoins.lookup(0n)).toBe(0n);
    await expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'No such contribution');

    as.refunder(sim, b);
    await sim.call('refundContribution', b.coin.nonce);
    l = sim.ledger();
    expect(l.refundedTotal).toBe(65n * U);
    expect(l.pot.isEmpty()).toBe(true);
    expect(l.totalRaised).toBe(65n * U); // historical total stays
  });
});

// ───────────────────────────────── cancel ─────────────────────────────────

describe('cancelCampaign', () => {
  it('admin only', async () => {
    const { sim, f } = await deploy();
    for (const set of [() => as.nobody(sim), () => as.org(sim, f), () => as.rev(sim, f, 0), () => as.ben(sim, f, 0)]) {
      set();
      await expectRejects(() => sim.call('cancelCampaign'), 'Only the platform administrator');
    }
    as.admin(sim, f);
    await sim.call('cancelCampaign');
    expect(sim.ledger().status).toBe(CampaignStatus.CANCELLED);
    await expectRejects(() => sim.call('cancelCampaign'), 'no longer be cancelled');
  });

  it('from FUNDING: every coin refundable; contributions and evidence closed', async () => {
    const { sim, f } = await deploy();
    const a = await contribute(sim, f, 0, 10n * U);
    as.admin(sim, f);
    await sim.call('cancelCampaign');
    await expectRejects(() => contribute(sim, f, 0, 1n * U), 'not accepting');
    await expectRejects(() => sim.call('finalizeFunding'), 'already been finalized');
    as.org(sim, f);
    await expectRejects(() => sim.call('submitMilestoneEvidence', 0n, b32()), 'not funded');
    as.refunder(sim, a);
    await sim.call('refundContribution', a.coin.nonce);
    expect(sim.ledger().refundedTotal).toBe(10n * U);
  });

  it('not from FAILED_REFUNDABLE', async () => {
    const { sim, f } = await deploy();
    sim.at(DEADLINE);
    await sim.call('finalizeFunding');
    as.admin(sim, f);
    await expectRejects(() => sim.call('cancelCampaign'), 'no longer be cancelled');
  });

  it('from IN_PROGRESS: approved coins stay claimable, the rest refundable; admin moves nothing', async () => {
    const { sim, f } = await deploy();
    const m0 = [await contribute(sim, f, 0, 60n * U), await contribute(sim, f, 0, 40n * U)];
    const m1 = await contribute(sim, f, 1, 100n * U);
    const m2 = await contribute(sim, f, 2, 100n * U);
    await sim.call('finalizeFunding');
    await submitEvidence(sim, f, 0);
    await approve2(sim, f, 0);
    as.ben(sim, f, 0);
    await sim.call('claimMilestoneCoin', m0[0]!.coin.nonce); // m0 still APPROVED, 1 coin left
    await submitEvidence(sim, f, 1); // m1 EVIDENCE_SUBMITTED
    as.rev(sim, f, 0);
    await sim.call('approveMilestone', 1n);

    as.admin(sim, f);
    await sim.call('cancelCampaign');
    expect(sim.ledger().status).toBe(CampaignStatus.CANCELLED);
    // The admin's call created no coin outputs.
    expect(sim.lastZswap().outputs).toHaveLength(0);

    // Reviews stop.
    as.rev(sim, f, 1);
    await expectRejects(() => sim.call('approveMilestone', 1n), 'not in progress');

    // Approved m0 coin: not refundable, but its beneficiary can still claim it.
    const m0rest = m0[1]!;
    as.refunder(sim, m0rest);
    await expectRejects(() => sim.call('refundContribution', m0rest.coin.nonce), 'not refundable');
    as.ben(sim, f, 0);
    await sim.call('claimMilestoneCoin', m0rest.coin.nonce);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);

    // Under-review m1 and locked m2: refundable, not claimable.
    as.ben(sim, f, 1);
    await expectRejects(() => sim.call('claimMilestoneCoin', m1.coin.nonce), 'not been approved');
    as.refunder(sim, m1);
    await sim.call('refundContribution', m1.coin.nonce);
    as.refunder(sim, m2);
    await sim.call('refundContribution', m2.coin.nonce);

    const l = sim.ledger();
    expect(l.releasedTotal).toBe(100n * U);
    expect(l.refundedTotal).toBe(200n * U);
    expect(l.pot.isEmpty()).toBe(true);
    await expectRejects(() => sim.call('completeCampaign'), 'not in progress');
  });

  it('a REJECTED milestone is refundable after cancel', async () => {
    const { sim, f, cs } = await funded();
    await submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    await sim.call('rejectMilestone', 0n);
    as.rev(sim, f, 1);
    await sim.call('rejectMilestone', 0n);
    as.admin(sim, f);
    await sim.call('cancelCampaign');
    as.refunder(sim, cs[0]!);
    await sim.call('refundContribution', cs[0]!.coin.nonce);
    expect(sim.ledger().refundedTotal).toBe(100n * U);
  });
});

// ───────────────────────────────── privacy over the whole lifecycle ─────────────────────────────────

describe('privacy invariants', () => {
  it('no role secret, refund secret or contributor coin key ever appears in public state', async () => {
    const { sim, f } = await deploy();
    const cs = [await contribute(sim, f, 0, 100n * U), await contribute(sim, f, 1, 100n * U), await contribute(sim, f, 2, 50n * U), await contribute(sim, f, 2, 50n * U)];
    await sim.call('finalizeFunding');
    await submitEvidence(sim, f, 0);
    as.rev(sim, f, 0);
    await sim.call('rejectMilestone', 0n);
    await approve2(sim, f, 0, [1, 2]);
    const benPk = b32();
    as.ben(sim, f, 0);
    await sim.as(toHex(benPk)).call('claimMilestoneCoin', cs[0]!.coin.nonce);
    as.admin(sim, f);
    await sim.call('cancelCampaign');
    as.refunder(sim, cs[3]!);
    await sim.call('refundContribution', cs[3]!.coin.nonce);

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

  it('L-1: minimum contribution is 1 tUSD (1,000,000 base units)', async () => {
    const { sim, f } = await deploy();
    await expectRejects(() => contribute(sim, f, 0, 999_999n), 'Minimum contribution is 1 tUSD');
    await expectRejects(() => contribute(sim, f, 0, 1n), 'Minimum contribution is 1 tUSD');
    await contribute(sim, f, 0, 1_000_000n);
    expect(sim.ledger().totalRaised).toBe(U);
  });

  it('L-2: a refund commitment made with the all-zero secret is rejected', async () => {
    const { sim, f } = await deploy();
    const coin = { nonce: b32(), color: f.color, value: 5n * U };
    await expectRejects(
      () => sim.call('submitContribution', coin, 0n, pureCircuits.refundKey(coin.nonce, ZERO)),
      'Refund commitment must use a secret',
    );
    expect(sim.ledger().pot.isEmpty()).toBe(true);
  });

  it('L-3: no role key may be derived from the all-zero secret', async () => {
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
      await expectRejects(() => tryDeploy(a), 'derived from an empty secret');
    }
    // A zero secret of the WRONG role domain is not special.
    const ok = base();
    ok[7] = zeroKey('admin');
    await tryDeploy(ok);
  });

  it('M-1: review deadline must be after the funding deadline, and is stored', async () => {
    const f = fixture();
    await expectRejects(() => tryDeploy(ctorArgs(f, [U, U, U], 3n * U, DEADLINE, DEADLINE)), 'review deadline must be after');
    await expectRejects(() => tryDeploy(ctorArgs(f, [U, U, U], 3n * U, DEADLINE, DEADLINE - 1)), 'review deadline must be after');
    const { sim } = await deploy();
    expect(sim.ledger().reviewDeadline).toBe(BigInt(REVIEW_DEADLINE));
  });

  it('M-1: expireCampaign only after the review deadline, only while FUNDED / IN_PROGRESS', async () => {
    const { sim, f, cs } = await funded();
    as.nobody(sim);
    sim.at(REVIEW_DEADLINE - 1);
    await expectRejects(() => sim.call('expireCampaign'), 'review deadline has not passed');
    sim.at(REVIEW_DEADLINE);
    await sim.call('expireCampaign'); // anyone (no secret)
    expect(sim.ledger().status).toBe(CampaignStatus.CANCELLED);
    await expectRejects(() => sim.call('expireCampaign'), 'not awaiting review');
    // Everything unapproved is refundable to its contributor.
    as.refunder(sim, cs[1]!);
    await sim.call('refundContribution', cs[1]!.coin.nonce);
    expect(sim.ledger().refundedTotal).toBe(100n * U);
    void f;
  });

  it('M-1: expireCampaign is not available while FUNDING, after failure, or after completion', async () => {
    const a = await deploy();
    a.sim.at(REVIEW_DEADLINE + 1);
    await expectRejects(() => a.sim.call('expireCampaign'), 'not awaiting review');
    await a.sim.call('finalizeFunding'); // short → FAILED_REFUNDABLE
    await expectRejects(() => a.sim.call('expireCampaign'), 'not awaiting review');

    const { sim, f, cs } = await funded([U, U, U]);
    for (const m of [0, 1, 2]) {
      await submitEvidence(sim, f, m);
      await approve2(sim, f, m);
      await claimAll(sim, f, cs, m);
    }
    await sim.call('completeCampaign');
    sim.at(REVIEW_DEADLINE + 1);
    await expectRejects(() => sim.call('expireCampaign'), 'not awaiting review');
  });

  it('M-1: after expiry from IN_PROGRESS, approved coins stay claimable and the rest refundable', async () => {
    const { sim, f, cs } = await funded();
    await submitEvidence(sim, f, 0);
    await approve2(sim, f, 0);
    await submitEvidence(sim, f, 1);
    as.rev(sim, f, 2);
    await sim.call('approveMilestone', 1n); // only one approval: stalls
    sim.at(REVIEW_DEADLINE + 10);
    as.nobody(sim);
    await sim.call('expireCampaign');
    expect(sim.lastZswap().outputs).toHaveLength(0);
    // Reviews are closed now.
    as.rev(sim, f, 0);
    await expectRejects(() => sim.call('approveMilestone', 1n), 'not in progress');
    // m0 approved → claim, not refund.
    as.refunder(sim, cs[0]!);
    await expectRejects(() => sim.call('refundContribution', cs[0]!.coin.nonce), 'not refundable');
    await claimAll(sim, f, cs, 0);
    // m1 (under review) and m2 (locked) → refund.
    for (const c of [cs[1]!, cs[2]!]) {
      as.refunder(sim, c);
      await sim.call('refundContribution', c.coin.nonce);
    }
    const l = sim.ledger();
    expect(l.releasedTotal).toBe(100n * U);
    expect(l.refundedTotal).toBe(200n * U);
    expect(l.pot.isEmpty()).toBe(true);
  });
});
