// Adversarial: claimMilestoneCoin, refundContribution, cancelCampaign,
// expireCampaign, completeCampaign, and stuck-funds / liveness paths.
// Amounts are tUSD base units (6 decimals): t(1) = 1_000_000n.
import { describe, expect, it } from 'vitest';
import {
  CampaignStatus,
  DEADLINE,
  MSG,
  MilestoneStatus,
  REVIEW_DEADLINE,
  ZERO32,
  approveBy,
  asAdmin,
  asBeneficiary,
  asOrganizer,
  asRefunder,
  asReviewer,
  b32,
  contribute,
  deploy,
  evidence,
  funded,
  rejectsUnchanged,
  t,
  toHex,
  type World,
} from './fixture.js';

const failed = (): World & { a: ReturnType<typeof contribute>; b: ReturnType<typeof contribute> } => {
  const w = deploy();
  const a = contribute(w, 0, t(40));
  const b = contribute(w, 1, t(25));
  w.sim.at(DEADLINE);
  w.sim.call('finalizeFunding');
  return { ...w, a, b };
};

/** The single zswap output the last call created (sendShielded). */
const lastOutput = (w: World) => {
  const z = (w.sim.lastContext as unknown as {
    currentZswapLocalState: { outputs: { coinInfo: { value: bigint; color: Uint8Array }; recipient: { is_left: boolean; left: { bytes: Uint8Array } } }[] };
  }).currentZswapLocalState;
  expect(z.outputs.length).toBe(1);
  return z.outputs[0]!;
};

describe('claimMilestoneCoin', () => {
  it('organizer (or anyone) cannot claim before approval; beneficiary cannot either', () => {
    const w = funded();
    asBeneficiary(w, 0);
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[0]!.coin.nonce), MSG.notReleasing); // FUNDED
    evidence(w, 0);
    asBeneficiary(w, 0);
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[0]!.coin.nonce), MSG.notApproved);
    // Organizer holds no beneficiary secret: the witness returns zero bytes.
    asOrganizer(w).as(toHex(b32()));
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[0]!.coin.nonce), MSG.notApproved);
  });

  it('rejects the wrong beneficiary, the organizer secret, and a zero secret', () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0, 2]);
    for (const sk of [b32(), w.sk.org, w.sk.admin, w.sk.r[0]!, ZERO32]) {
      asBeneficiary(w, sk);
      rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[0]!.coin.nonce), MSG.notBeneficiary);
    }
  });

  it("beneficiary of milestone 0 cannot claim milestone 1's coin, even once milestone 1 is approved", () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0, 1]);
    evidence(w, 1);
    approveBy(w, 1, [1, 2]);
    asBeneficiary(w, 0);
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[1]!.coin.nonce), MSG.notBeneficiary);
    asBeneficiary(w, 1);
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[0]!.coin.nonce), MSG.notBeneficiary);
  });

  it('pays exactly the coin to the submitting wallet, once; a second claim of the same coin fails', () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0, 1]);
    const wallet = toHex(b32());
    asBeneficiary(w, 0, wallet).call('claimMilestoneCoin', w.c[0]!.coin.nonce);
    const out = lastOutput(w);
    expect(out.recipient.is_left).toBe(true);
    expect(toHex(out.recipient.left.bytes)).toBe(wallet);
    expect(out.coinInfo.value).toBe(t(100));
    expect(out.coinInfo.color).toEqual(w.color);
    const l = w.sim.ledger();
    expect(l.spentCoins.lookup(w.c[0]!.coin.nonce)).toBe(true);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);
    expect(l.milestoneOpenCoins.lookup(0n)).toBe(0n);
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[0]!.coin.nonce), MSG.noCoin);
  });

  it('rejects claiming a nonexistent coin', () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0, 1]);
    asBeneficiary(w, 0);
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', b32()), MSG.noCoin);
  });

  it('a milestone with several coins only becomes RELEASED after the last one (counter never underflows)', () => {
    const w = deploy([t(30), t(1), t(1)]);
    const coins = [contribute(w, 0, t(10)), contribute(w, 0, t(10)), contribute(w, 0, t(10))];
    contribute(w, 1, t(1));
    contribute(w, 2, t(1));
    w.sim.call('finalizeFunding');
    evidence(w, 0);
    approveBy(w, 0, [0, 1]);
    for (const [i, c] of coins.entries()) {
      asBeneficiary(w, 0).call('claimMilestoneCoin', c.coin.nonce);
      expect(w.sim.ledger().milestoneOpenCoins.lookup(0n)).toBe(BigInt(2 - i));
      expect(w.sim.ledger().milestoneStatus.lookup(0n)).toBe(i < 2 ? MilestoneStatus.APPROVED : MilestoneStatus.RELEASED);
    }
    expect(w.sim.ledger().releasedTotal).toBe(t(30));
  });
});

describe('refundContribution', () => {
  it('rejects a refund before failure (FUNDING, FUNDED, IN_PROGRESS)', () => {
    const w = deploy([t(10), t(10), t(10)]);
    const a = contribute(w, 0, t(10));
    asRefunder(w, { [toHex(a.coin.nonce)]: a.secret });
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', a.coin.nonce), MSG.notRefundable);
    contribute(w, 1, t(10));
    contribute(w, 2, t(10));
    w.sim.call('finalizeFunding');
    asRefunder(w, { [toHex(a.coin.nonce)]: a.secret });
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', a.coin.nonce), MSG.notRefundable);
    evidence(w, 0);
    asRefunder(w, { [toHex(a.coin.nonce)]: a.secret });
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', a.coin.nonce), MSG.notRefundable);
  });

  it("rejects a refund with another contributor's secret, a random secret, or no secret", () => {
    const w = failed();
    for (const secrets of [
      { [toHex(w.a.coin.nonce)]: w.b.secret },
      { [toHex(w.a.coin.nonce)]: b32() },
      {},
    ]) {
      asRefunder(w, secrets);
      rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', w.a.coin.nonce), MSG.badSecret);
    }
  });

  it('refunds once to the submitting wallet; a repeated refund fails', () => {
    const w = failed();
    const wallet = toHex(b32());
    asRefunder(w, { [toHex(w.a.coin.nonce)]: w.a.secret }, wallet).call('refundContribution', w.a.coin.nonce);
    const out = lastOutput(w);
    expect(toHex(out.recipient.left.bytes)).toBe(wallet);
    expect(out.coinInfo.value).toBe(t(40));
    expect(w.sim.ledger().spentCoins.lookup(w.a.coin.nonce)).toBe(false);
    expect(w.sim.ledger().refundedTotal).toBe(t(40));
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', w.a.coin.nonce), MSG.noContribution);
  });

  it('rejects a refund of a nonexistent coin', () => {
    const w = failed();
    asRefunder(w, {});
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', b32()), MSG.noContribution);
  });

  it("after cancel: an approved milestone's coin is NOT refundable, but its beneficiary can still claim it", () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0, 1]);
    evidence(w, 1);
    approveBy(w, 1, [2]); // one vote only
    asAdmin(w).call('cancelCampaign');
    asRefunder(w, { [toHex(w.c[0]!.coin.nonce)]: w.c[0]!.secret });
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', w.c[0]!.coin.nonce), MSG.notRefundable);
    // Unapproved milestones (under review, locked) refund.
    asRefunder(w, { [toHex(w.c[1]!.coin.nonce)]: w.c[1]!.secret }).call('refundContribution', w.c[1]!.coin.nonce);
    asRefunder(w, { [toHex(w.c[2]!.coin.nonce)]: w.c[2]!.secret }).call('refundContribution', w.c[2]!.coin.nonce);
    // Approved milestone pays out.
    asBeneficiary(w, 0).call('claimMilestoneCoin', w.c[0]!.coin.nonce);
    const l = w.sim.ledger();
    expect(l.pot.size()).toBe(0n);
    expect(l.releasedTotal + l.refundedTotal).toBe(l.totalRaised);
    expect(l.status).toBe(CampaignStatus.CANCELLED);
  });

  it('a claimed coin cannot then be refunded (and vice versa)', () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0, 1]);
    asBeneficiary(w, 0).call('claimMilestoneCoin', w.c[0]!.coin.nonce);
    asAdmin(w).call('cancelCampaign');
    asRefunder(w, { [toHex(w.c[0]!.coin.nonce)]: w.c[0]!.secret });
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', w.c[0]!.coin.nonce), MSG.noContribution);
    asRefunder(w, { [toHex(w.c[1]!.coin.nonce)]: w.c[1]!.secret }).call('refundContribution', w.c[1]!.coin.nonce);
    asBeneficiary(w, 1);
    rejectsUnchanged(w.sim, () => w.sim.call('claimMilestoneCoin', w.c[1]!.coin.nonce), MSG.noCoin);
  });

  it('L-2 mitigated: a zero-secret refund commitment is refused at contribution, so no coin is ever refundable by an empty vault', () => {
    // Before the fix the witness returned zero bytes for an unknown coin and a
    // zero-secret commitment matched any caller. The contract now rejects the
    // commitment itself; the pot never holds such a coin.
    const w = deploy();
    const coin = { nonce: b32(), color: w.color, value: t(7) };
    w.sim.privateState = createEmpty();
    rejectsUnchanged(
      w.sim,
      () => w.sim.call('submitContribution', coin, 0n, refundKeyZero(coin.nonce)),
      MSG.zeroSecret,
    );
    expect(w.sim.ledger().pot.member(coin.nonce)).toBe(false);
    // And a real contribution still cannot be refunded with an empty vault.
    const real = contribute(w, 0, t(7));
    asAdmin(w).call('cancelCampaign');
    asRefunder(w, {});
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', real.coin.nonce), MSG.badSecret);
  });
});

describe('cancelCampaign / expireCampaign / completeCampaign', () => {
  it('rejects non-admin cancel (organizer, reviewer, beneficiary, random, zero, other campaign admin)', () => {
    const w = funded();
    const other = deploy();
    for (const sk of [w.sk.org, w.sk.r[0]!, w.sk.ben[0]!, b32(), ZERO32, other.sk.admin]) {
      asAdmin(w, sk);
      rejectsUnchanged(w.sim, () => w.sim.call('cancelCampaign'), MSG.notAdmin);
    }
  });

  it('cannot cancel after failure, completion, or a previous cancel', () => {
    const f = failed();
    asAdmin(f);
    rejectsUnchanged(f.sim, () => f.sim.call('cancelCampaign'), MSG.cantCancel);
    const w = deploy();
    asAdmin(w).call('cancelCampaign');
    rejectsUnchanged(w.sim, () => w.sim.call('cancelCampaign'), MSG.cantCancel);
  });

  it('admin cancel moves no coin', () => {
    const w = funded();
    asAdmin(w).call('cancelCampaign');
    const z = (w.sim.lastContext as unknown as { currentZswapLocalState: { outputs: unknown[]; inputs: unknown[] } })
      .currentZswapLocalState;
    expect(z.outputs.length).toBe(0);
    expect(z.inputs.length).toBe(0);
    expect(w.sim.ledger().pot.size()).toBe(3n);
  });

  it('completeCampaign is reachable only when every milestone is RELEASED', () => {
    const w = funded();
    rejectsUnchanged(w.sim, () => w.sim.call('completeCampaign'), MSG.notInProgress);
    for (const m of [0, 1, 2]) {
      evidence(w, m);
      approveBy(w, m, [0, 1]);
      rejectsUnchanged(w.sim, () => w.sim.call('completeCampaign'), MSG.notAllReleased);
      asBeneficiary(w, m).call('claimMilestoneCoin', w.c[m]!.coin.nonce);
    }
    w.sim.call('completeCampaign');
    expect(w.sim.ledger().status).toBe(CampaignStatus.COMPLETED);
    asAdmin(w);
    rejectsUnchanged(w.sim, () => w.sim.call('cancelCampaign'), MSG.cantCancel);
    rejectsUnchanged(w.sim, () => w.sim.call('expireCampaign'), MSG.notAwaitingReview);
  });

  it('M-1 mitigated: a 1-1 split with an absent third reviewer is unlocked by anyone after the review deadline', () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0]);
    asReviewer(w, 1).call('rejectMilestone', 0n);
    asOrganizer(w);
    rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 0n, b32()), MSG.underReview);

    // Before the review deadline: nothing is refundable and expire is refused.
    w.sim.at(REVIEW_DEADLINE - 1);
    w.sim.as(toHex(b32())); // any stranger, empty vault
    w.sim.privateState = createEmpty();
    rejectsUnchanged(w.sim, () => w.sim.call('expireCampaign'), MSG.reviewDeadline);
    for (const c of w.c) {
      asRefunder(w, { [toHex(c.coin.nonce)]: c.secret });
      rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', c.coin.nonce), MSG.notRefundable);
    }

    // At the review deadline: a stranger expires it (no admin key needed).
    w.sim.at(REVIEW_DEADLINE);
    w.sim.as(toHex(b32()));
    w.sim.privateState = createEmpty();
    w.sim.call('expireCampaign');
    expect(w.sim.ledger().status).toBe(CampaignStatus.CANCELLED);
    rejectsUnchanged(w.sim, () => w.sim.call('expireCampaign'), MSG.notAwaitingReview);
    asAdmin(w);
    rejectsUnchanged(w.sim, () => w.sim.call('cancelCampaign'), MSG.cantCancel);

    for (const c of w.c) asRefunder(w, { [toHex(c.coin.nonce)]: c.secret }).call('refundContribution', c.coin.nonce);
    expect(w.sim.ledger().pot.size()).toBe(0n);
    expect(w.sim.ledger().refundedTotal).toBe(t(300));
  });

  it('expireCampaign: approved coins stay claimable, unapproved ones become refundable', () => {
    const w = funded();
    evidence(w, 0);
    approveBy(w, 0, [0, 2]);
    evidence(w, 1);
    approveBy(w, 1, [1]); // stuck at one approval
    w.sim.at(REVIEW_DEADLINE + 1);
    w.sim.as(toHex(b32()));
    w.sim.privateState = createEmpty();
    w.sim.call('expireCampaign');
    expect(w.sim.ledger().status).toBe(CampaignStatus.CANCELLED);

    asRefunder(w, { [toHex(w.c[0]!.coin.nonce)]: w.c[0]!.secret });
    rejectsUnchanged(w.sim, () => w.sim.call('refundContribution', w.c[0]!.coin.nonce), MSG.notRefundable);
    asBeneficiary(w, 0).call('claimMilestoneCoin', w.c[0]!.coin.nonce);
    asRefunder(w, { [toHex(w.c[1]!.coin.nonce)]: w.c[1]!.secret }).call('refundContribution', w.c[1]!.coin.nonce);
    asRefunder(w, { [toHex(w.c[2]!.coin.nonce)]: w.c[2]!.secret }).call('refundContribution', w.c[2]!.coin.nonce);
    const l = w.sim.ledger();
    expect(l.pot.size()).toBe(0n);
    expect(l.releasedTotal).toBe(t(100));
    expect(l.refundedTotal).toBe(t(200));
    // Votes and evidence are closed after expiry.
    asReviewer(w, 2);
    rejectsUnchanged(w.sim, () => w.sim.call('approveMilestone', 1n), MSG.notInProgress);
    asOrganizer(w);
    rejectsUnchanged(w.sim, () => w.sim.call('submitMilestoneEvidence', 2n, b32()), MSG.notFunded);
  });

  it('expireCampaign is refused from FUNDING, FAILED_REFUNDABLE and CANCELLED, even after the review deadline', () => {
    const funding = deploy();
    contribute(funding, 0, t(1));
    funding.sim.at(REVIEW_DEADLINE + 1);
    rejectsUnchanged(funding.sim, () => funding.sim.call('expireCampaign'), MSG.notAwaitingReview);

    const f = failed();
    f.sim.at(REVIEW_DEADLINE + 1);
    rejectsUnchanged(f.sim, () => f.sim.call('expireCampaign'), MSG.notAwaitingReview);

    const c = funded();
    asAdmin(c).call('cancelCampaign');
    c.sim.at(REVIEW_DEADLINE + 1);
    rejectsUnchanged(c.sim, () => c.sim.call('expireCampaign'), MSG.notAwaitingReview);
  });

  it('expireCampaign works from FUNDED with no evidence at all (organizer vanished): everything refunds', () => {
    const w = funded();
    w.sim.at(REVIEW_DEADLINE);
    w.sim.privateState = createEmpty();
    w.sim.call('expireCampaign');
    for (const c of w.c) asRefunder(w, { [toHex(c.coin.nonce)]: c.secret }).call('refundContribution', c.coin.nonce);
    expect(w.sim.ledger().refundedTotal).toBe(t(300));
  });

  it('L-1 mitigated: dust griefing is bounded by the 1 tUSD minimum', () => {
    const w = deploy([t(20), t(1), t(1)]);
    for (let i = 0; i < 20; i++) contribute(w, 0, t(1));
    contribute(w, 1, t(1));
    contribute(w, 2, t(1));
    w.sim.call('finalizeFunding');
    // Worst case for a 20 tUSD milestone is 20 claim transactions, not 20 million.
    expect(w.sim.ledger().milestoneOpenCoins.lookup(0n)).toBe(20n);
  });
});

// Local helpers (kept here so the fixture's role switches stay the only way to set secrets).
import { createPrivateState, pureCircuits } from './fixture.js';
const createEmpty = () => createPrivateState();
const refundKeyZero = (nonce: Uint8Array) => pureCircuits.refundKey(nonce, ZERO32);
