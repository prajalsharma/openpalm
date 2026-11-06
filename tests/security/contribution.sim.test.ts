// Adversarial: constructor, submitContribution and finalizeFunding.
// Amounts are tUSD base units (6 decimals): t(1) = 1_000_000n.
import { describe, expect, it } from 'vitest';
import { Sim } from '../helpers/sim.js';
import { Contract, ledger } from '../../contracts/managed/CampaignEscrow/contract/index.js';
import { witnesses } from '../../contracts/witnesses.js';
import {
  CampaignStatus,
  DEADLINE,
  MSG,
  TUSD,
  ZERO32,
  asAdmin,
  asRefunder,
  b32,
  contribute,
  createPrivateState,
  deploy,
  pureCircuits,
  rejectsUnchanged,
  role,
  t,
  toHex,
  type DeployOpts,
  type World,
} from './fixture.js';

const tryContribute = (
  w: World,
  milestone: bigint,
  coin: { nonce: Uint8Array; color: Uint8Array; value: bigint },
  secret: Uint8Array = b32(),
) => {
  w.sim.privateState = createPrivateState();
  w.sim.as(toHex(b32()));
  return () => w.sim.call('submitContribution', coin, milestone, pureCircuits.refundKey(coin.nonce, secret));
};

describe('constructor hardening', () => {
  const deployArgs = (over: { reviewDeadline?: number; zero?: DeployOpts['zeroSecretRole'] } = {}) =>
    () => deploy(undefined, { reviewDeadline: over.reviewDeadline, zeroSecretRole: over.zero });

  it.each(['organizer', 'admin', 'reviewer', 'beneficiary'] as const)(
    'rejects a %s key derived from the all-zero secret (what an empty vault returns)',
    (which) => {
      expect(deployArgs({ zero: which })).toThrow(`failed assert: ${MSG.zeroRoleKey}`);
    },
  );

  it('rejects a review deadline at or before the funding deadline', () => {
    expect(deployArgs({ reviewDeadline: DEADLINE })).toThrow(`failed assert: ${MSG.reviewAfterFunding}`);
    expect(deployArgs({ reviewDeadline: DEADLINE - 1 })).toThrow(`failed assert: ${MSG.reviewAfterFunding}`);
    expect(deployArgs({ reviewDeadline: DEADLINE + 1 })).not.toThrow();
  });

  it('rejects allocations that do not add up to the target, and a zero allocation', () => {
    const id = b32();
    const key = (r: string, s: Uint8Array) => pureCircuits.roleKey(role(`openpalm:${r}`), id, s);
    const args = (target: bigint, alloc: [bigint, bigint, bigint]) =>
      [
        id, b32(), b32(), target, BigInt(DEADLINE), BigInt(DEADLINE + 1), alloc,
        key('organizer', b32()), key('admin', b32()),
        [b32(), b32(), b32()].map((s) => key('reviewer', s)),
        [b32(), b32(), b32()].map((s) => key('beneficiary', s)),
      ] as never;
    const run = (target: bigint, alloc: [bigint, bigint, bigint]) => () =>
      Sim.deploy({ contract: new Contract(witnesses), ledger, privateState: createPrivateState(), args: args(target, alloc) });
    expect(run(t(3), [t(1), t(1), t(2)])).toThrow('Milestone allocations must add up to the target');
    expect(run(t(2), [t(1), t(1), 0n])).toThrow('Every milestone needs a non-zero allocation');
  });
});

describe('submitContribution — rejected inputs', () => {
  it('rejects a coin of the wrong token color', () => {
    const w = deploy();
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: b32(), value: t(10) }), MSG.color);
  });

  it('rejects a zero-value coin', () => {
    const w = deploy();
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: w.color, value: 0n }), MSG.zero);
  });

  it('minimum contribution: 999_999 base units rejected, exactly 1 tUSD accepted', () => {
    const w = deploy();
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: w.color, value: TUSD - 1n }), MSG.minimum);
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: w.color, value: 1n }), MSG.minimum);
    contribute(w, 0, TUSD);
    expect(w.sim.ledger().totalRaised).toBe(1_000_000n);
    // Above the minimum, odd amounts are fine (no multiple-of-1-tUSD rule).
    contribute(w, 0, TUSD + 1n);
    expect(w.sim.ledger().totalRaised).toBe(2_000_001n);
  });

  it('rejects a refund commitment built with the all-zero secret (L-2)', () => {
    const w = deploy();
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: w.color, value: t(5) }, ZERO32), MSG.zeroSecret);
  });

  it.each([3n, 255n])('rejects milestone id %s', (m) => {
    const w = deploy();
    rejectsUnchanged(w.sim, tryContribute(w, m, { nonce: b32(), color: w.color, value: t(1) }), MSG.milestone);
  });

  it('rejects a milestone id that does not fit Uint<8> (256) before any state change', () => {
    const w = deploy();
    const before = w.sim.ledger().totalRaised;
    expect(tryContribute(w, 256n, { nonce: b32(), color: w.color, value: t(1) })).toThrow(/expected value of type Uint<0\.\.256> but received 256n/);
    expect(w.sim.ledger().totalRaised).toBe(before);
  });

  it('rejects a duplicate nonce of a coin still in escrow (same and different milestone)', () => {
    const w = deploy();
    const a = contribute(w, 0, t(10));
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: a.coin.nonce, color: w.color, value: t(10) }), MSG.nonceUsed);
    rejectsUnchanged(w.sim, tryContribute(w, 1n, { nonce: a.coin.nonce, color: w.color, value: t(5) }), MSG.nonceUsed);
  });

  it("a refunded coin's nonce can never be reused: status gate fires first (spentCoins guard is defence in depth)", () => {
    const w = deploy();
    const a = contribute(w, 0, t(10));
    asAdmin(w).call('cancelCampaign');
    asRefunder(w, { [toHex(a.coin.nonce)]: a.secret }).call('refundContribution', a.coin.nonce);
    expect(w.sim.ledger().spentCoins.lookup(a.coin.nonce)).toBe(false);
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: a.coin.nonce, color: w.color, value: t(10) }), MSG.notAccepting);
  });

  it('rejects exceeding a milestone allocation, including by one base unit', () => {
    const w = deploy([t(100), t(50), t(50)]);
    rejectsUnchanged(w.sim, tryContribute(w, 1n, { nonce: b32(), color: w.color, value: t(50) + 1n }), MSG.exceeds);
    contribute(w, 1, t(30));
    rejectsUnchanged(w.sim, tryContribute(w, 1n, { nonce: b32(), color: w.color, value: t(20) + 1n }), MSG.exceeds);
    contribute(w, 1, t(20)); // exactly fills
    rejectsUnchanged(w.sim, tryContribute(w, 1n, { nonce: b32(), color: w.color, value: t(1) }), MSG.exceeds);
  });

  it('cannot exceed the funding goal: once every milestone is full nothing more is accepted', () => {
    const w = deploy([t(10), t(10), t(10)]);
    contribute(w, 0, t(10));
    contribute(w, 1, t(10));
    contribute(w, 2, t(10));
    expect(w.sim.ledger().totalRaised).toBe(t(30));
    for (const m of [0n, 1n, 2n]) {
      rejectsUnchanged(w.sim, tryContribute(w, m, { nonce: b32(), color: w.color, value: t(1) }), MSG.exceeds);
    }
  });

  it('rejects a huge value that would overflow Uint<128> when added', () => {
    const w = deploy();
    contribute(w, 0, t(1));
    const huge = (1n << 128n) - 1n;
    expect(tryContribute(w, 0n, { nonce: b32(), color: w.color, value: huge })).toThrow(/cast from Field or Uint value to smaller Uint value failed/);
    expect(w.sim.ledger().milestoneRaised.lookup(0n)).toBe(t(1));
  });

  it('rejects at exactly the deadline and after it (blockTimeLt is strict)', () => {
    const w = deploy();
    w.sim.at(DEADLINE - 1);
    contribute(w, 0, t(1)); // last second still accepted
    w.sim.at(DEADLINE);
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: w.color, value: t(1) }), MSG.deadline);
    w.sim.at(DEADLINE + 3600);
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: w.color, value: t(1) }), MSG.deadline);
  });

  it('rejects contributions after funding closed: FUNDED, FAILED_REFUNDABLE, CANCELLED', () => {
    const full = deploy([t(1), t(1), t(1)]);
    contribute(full, 0, t(1));
    contribute(full, 1, t(1));
    contribute(full, 2, t(1));
    full.sim.call('finalizeFunding');
    rejectsUnchanged(full.sim, tryContribute(full, 0n, { nonce: b32(), color: full.color, value: t(1) }), MSG.notAccepting);

    const failed = deploy();
    contribute(failed, 0, t(1));
    failed.sim.at(DEADLINE);
    failed.sim.call('finalizeFunding');
    expect(failed.sim.ledger().status).toBe(CampaignStatus.FAILED_REFUNDABLE);
    // A status gate comes before the deadline gate.
    failed.sim.at(DEADLINE - 10);
    rejectsUnchanged(failed.sim, tryContribute(failed, 0n, { nonce: b32(), color: failed.color, value: t(1) }), MSG.notAccepting);

    const cancelled = deploy();
    asAdmin(cancelled).call('cancelCampaign');
    rejectsUnchanged(cancelled.sim, tryContribute(cancelled, 0n, { nonce: b32(), color: cancelled.color, value: t(1) }), MSG.notAccepting);
  });
});

describe('finalizeFunding', () => {
  it('cannot fail a campaign before the deadline, and cannot be run twice', () => {
    const w = deploy();
    contribute(w, 0, t(99));
    rejectsUnchanged(w.sim, () => w.sim.call('finalizeFunding'), MSG.stillOpen);
    w.sim.at(DEADLINE - 1);
    rejectsUnchanged(w.sim, () => w.sim.call('finalizeFunding'), MSG.stillOpen);
    w.sim.at(DEADLINE);
    w.sim.call('finalizeFunding');
    expect(w.sim.ledger().status).toBe(CampaignStatus.FAILED_REFUNDABLE);
    rejectsUnchanged(w.sim, () => w.sim.call('finalizeFunding'), MSG.finalized);
  });

  it('a fully funded campaign finalizes to FUNDED even after the deadline (no griefing by delay)', () => {
    const w = deploy([t(1), t(1), t(1)]);
    contribute(w, 0, t(1));
    contribute(w, 1, t(1));
    contribute(w, 2, t(1));
    w.sim.at(DEADLINE + 86_400);
    w.sim.call('finalizeFunding');
    expect(w.sim.ledger().status).toBe(CampaignStatus.FUNDED);
  });

  it('griefing: a front-runner can make an honest contribution fail by taking the remaining room', () => {
    const w = deploy([t(100), t(1), t(1)]);
    contribute(w, 0, t(60));
    contribute(w, 0, t(39)); // attacker takes all but 1 tUSD
    // The honest 40-tUSD contribution built against the old state now fails.
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: b32(), color: w.color, value: t(40) }), MSG.exceeds);
  });

  it("griefing: a front-runner who copies a pending contribution's public nonce makes it fail", () => {
    const w = deploy();
    const victimNonce = b32();
    contribute(w, 0, t(1), { nonce: victimNonce }); // attacker's own coin, victim's nonce
    rejectsUnchanged(w.sim, tryContribute(w, 0n, { nonce: victimNonce, color: w.color, value: t(50) }), MSG.nonceUsed);
  });
});
