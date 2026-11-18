// Adversarial: evidence submission and the 2-of-3 review.
import { describe, expect, it } from 'vitest';
import {
  CampaignStatus,
  MSG,
  MilestoneStatus,
  approveBy,
  asAdmin,
  asBeneficiary,
  asOrganizer,
  asReviewer,
  b32,
  contribute,
  deploy,
  evidence,
  funded,
  pureCircuits,
  rejectBy,
  rejectsUnchanged,
  t,
} from './fixture.js';

describe('submitMilestoneEvidence', () => {
  it('rejects evidence from anyone but the organizer (random secret, reviewer/admin/beneficiary secrets, zero secret)', async () => {
    const w = await funded();
    for (const sk of [b32(), w.sk.r[0]!, w.sk.admin, w.sk.ben[0]!, new Uint8Array(32)]) {
      asOrganizer(w, sk);
      await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 0n, b32()), MSG.notOrganizer);
    }
  });

  it('rejects the organizer key of another campaign (campaign-id binding)', async () => {
    const a = await funded();
    const b = await funded();
    asOrganizer(a, b.sk.org);
    await rejectsUnchanged(a.sim, () => a.sim.call('submitMilestoneEvidence', 0n, b32()), MSG.notOrganizer);
    expect(pureCircuits.roleKey(new Uint8Array(32), a.id, a.sk.org)).not.toEqual(
      pureCircuits.roleKey(new Uint8Array(32), b.id, a.sk.org),
    );
  });

  it('rejects evidence before the campaign is funded', async () => {
    const w = await deploy();
    await contribute(w, 0, t(100));
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 0n, b32()), MSG.notFunded);
  });

  it.each([3n, 255n])('rejects evidence for milestone %s', async (m) => {
    const w = await funded();
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', m, b32()), MSG.milestone);
  });

  it('rejects out-of-order evidence (m1 or m2 before m0 approved; m2 before m1 approved)', async () => {
    const w = await funded();
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 1n, b32()), MSG.prevFirst);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 2n, b32()), MSG.prevFirst);
    await evidence(w, 0);
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 1n, b32()), MSG.prevFirst);
    await approveBy(w, 0, [0]); // one approval is not enough
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 1n, b32()), MSG.prevFirst);
    await approveBy(w, 0, [1]);
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 2n, b32()), MSG.prevFirst);
    await evidence(w, 1);
    expect(w.sim.ledger().milestoneStatus.lookup(1n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
  });

  it('rejects replacing evidence that is under review or approved', async () => {
    const w = await funded();
    await evidence(w, 0);
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 0n, b32()), MSG.underReview);
    await approveBy(w, 0, [0, 1]);
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 0n, b32()), MSG.underReview);
  });

  it('rejects evidence after cancel', async () => {
    const w = await funded();
    await asAdmin(w).call('cancelCampaign');
    asOrganizer(w);
    await rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 0n, b32()), MSG.notFunded);
  });
});

describe('approve / reject', () => {
  it('rejects votes from non-reviewers (random, organizer, admin, beneficiary, zero, other campaign reviewer)', async () => {
    const w = await funded();
    const other = await funded();
    await evidence(w, 0);
    for (const sk of [b32(), w.sk.org, w.sk.admin, w.sk.ben[0]!, new Uint8Array(32), other.sk.r[0]!]) {
      asReviewer(w, sk);
      await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 0n), MSG.notReviewer);
      await rejectsUnchanged(w.sim, () => w.sim.call('rejectMilestone', 0n), MSG.notReviewer);
    }
  });

  it('rejects approve-then-approve and approve-then-reject by the same reviewer', async () => {
    const w = await funded();
    await evidence(w, 0);
    await approveBy(w, 0, [1]);
    asReviewer(w, 1);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 0n), MSG.alreadyVoted);
    await rejectsUnchanged(w.sim, () => w.sim.call('rejectMilestone', 0n), MSG.alreadyVoted);
    expect(w.sim.ledger().approvalCount.lookup(0n)).toBe(1n);
    expect(w.sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
  });

  it('rejects reject-then-reject and reject-then-approve by the same reviewer', async () => {
    const w = await funded();
    await evidence(w, 0);
    await rejectBy(w, 0, [2]);
    asReviewer(w, 2);
    await rejectsUnchanged(w.sim, () => w.sim.call('rejectMilestone', 0n), MSG.alreadyVoted);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 0n), MSG.alreadyVoted);
  });

  it('one approval cannot release; a 1-1 split stays under review', async () => {
    const w = await funded();
    await evidence(w, 0);
    await approveBy(w, 0, [0]);
    await rejectBy(w, 0, [1]);
    const l = w.sim.ledger();
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    asBeneficiary(w, 0);
    await rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[0]!.coin.nonce), MSG.notApproved);
  });

  it('rejects votes when there is no evidence (LOCKED), after APPROVED, after REJECTED', async () => {
    const w = await funded();
    // FUNDED, no evidence: the status gate fires.
    asReviewer(w, 0);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 0n), MSG.notInProgress);
    await evidence(w, 0);
    asReviewer(w, 0);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 1n), MSG.noEvidence);
    await approveBy(w, 0, [0, 1]);
    asReviewer(w, 2);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 0n), MSG.noEvidence);
    await rejectsUnchanged(w.sim, () => w.sim.call('rejectMilestone', 0n), MSG.noEvidence);

    await evidence(w, 1);
    await rejectBy(w, 1, [0, 2]);
    expect(w.sim.ledger().milestoneStatus.lookup(1n)).toBe(MilestoneStatus.REJECTED);
    asReviewer(w, 1);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 1n), MSG.noEvidence);
  });

  it.each([3n, 255n])('rejects votes on milestone %s', async (m) => {
    const w = await funded();
    await evidence(w, 0);
    asReviewer(w, 0);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', m), MSG.milestone);
    await rejectsUnchanged(w.sim, () => w.sim.call('rejectMilestone', m), MSG.milestone);
  });

  it('rejects votes after cancel', async () => {
    const w = await funded();
    await evidence(w, 0);
    await approveBy(w, 0, [0]);
    await asAdmin(w).call('cancelCampaign');
    asReviewer(w, 1);
    await rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 0n), MSG.notInProgress);
  });

  it('REJECTED → new evidence opens a fresh round; old votes do not carry over and the same reviewer can vote again', async () => {
    const w = await funded();
    const h1 = await evidence(w, 0);
    await approveBy(w, 0, [0]);
    await rejectBy(w, 0, [1, 2]);
    expect(w.sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.REJECTED);
    const h2 = await evidence(w, 0);
    const l = w.sim.ledger();
    expect(l.evidenceRound.lookup(0n)).toBe(2n);
    expect(l.approvalCount.lookup(0n)).toBe(0n);
    expect(l.rejectionCount.lookup(0n)).toBe(0n);
    expect(l.evidenceHash.lookup(0n)).toEqual(h2);
    expect(h2).not.toEqual(h1);
    await approveBy(w, 0, [0]); // reviewer 0 voted in round 1 too
    expect(w.sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    await approveBy(w, 0, [1]);
    expect(w.sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
    expect(w.sim.ledger().votes.size()).toBe(5n);
  });

  it('status after the first evidence is IN_PROGRESS', async () => {
    const w = await funded();
    await evidence(w, 0);
    expect(w.sim.ledger().status).toBe(CampaignStatus.IN_PROGRESS);
  });
});
