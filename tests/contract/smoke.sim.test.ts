// Lead's Phase-1 proof: the smallest end-to-end lifecycle in the simulator.
// The full functional suite lives in escrow.sim.test.ts (Agent 1) and the
// adversarial suite in tests/security (Agent 5).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Sim, expectRejects } from '../helpers/sim.js';
import {
  CampaignStatus,
  Contract,
  MilestoneStatus,
  ledger,
  pureCircuits,
} from '../../contracts/managed/CampaignEscrow/contract/index.js';
import { createPrivateState, toHex, witnesses } from '../../contracts/witnesses.js';

const b32 = () => new Uint8Array(randomBytes(32));
const role = (r: string) => {
  const out = new Uint8Array(32);
  out.set(new TextEncoder().encode(r));
  return out;
};

const ID = b32();
const COLOR = b32();
const NOW = 1_800_000_000;
const DEADLINE = NOW + 7 * 86400;
const U = 1_000_000n; // 1 tUSD; contract minimum contribution
const sk = { org: b32(), admin: b32(), r: [b32(), b32(), b32()], ben: [b32(), b32(), b32()] };
const key = (r: string, s: Uint8Array) => pureCircuits.roleKey(role(`openpalm:${r}`), ID, s);

const deploy = async (alloc: [bigint, bigint, bigint] = [100n * U, 100n * U, 100n * U]) => {
  const sim = await Sim.deploy({
    contract: new Contract(witnesses),
    ledger,
    privateState: createPrivateState(),
    args: [
      ID,
      b32(),
      COLOR,
      alloc[0] + alloc[1] + alloc[2],
      BigInt(DEADLINE),
      BigInt(DEADLINE + 30 * 86400),
      alloc,
      key('organizer', sk.org),
      key('admin', sk.admin),
      sk.r.map((s) => key('reviewer', s)),
      sk.ben.map((s) => key('beneficiary', s)),
    ],
  });
  return sim.at(NOW);
};

const contribute = async (sim: Awaited<ReturnType<typeof deploy>>, milestone: number, value: bigint) => {
  const coin = { nonce: b32(), color: COLOR, value };
  const secret = b32();
  sim.privateState = createPrivateState();
  await sim.as(toHex(b32())).call('submitContribution', coin, BigInt(milestone), pureCircuits.refundKey(coin.nonce, secret));
  return { coin, secret };
};

describe('CampaignEscrow smoke (simulator)', () => {
  it('funds, reviews 2-of-3, and pays the beneficiary', async () => {
    const sim = await deploy();
    const c = [await contribute(sim, 0, 100n * U), await contribute(sim, 1, 100n * U), await contribute(sim, 2, 100n * U)];
    expect(sim.ledger().totalRaised).toBe(300n * U);

    await sim.call('finalizeFunding');
    expect(sim.ledger().status).toBe(CampaignStatus.FUNDED);

    sim.privateState = createPrivateState({ organizerSecretKey: sk.org });
    await sim.call('submitMilestoneEvidence', 0n, b32());

    sim.privateState = createPrivateState({ reviewerSecretKey: sk.r[0] });
    await sim.call('approveMilestone', 0n);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    await expectRejects(() => sim.call('approveMilestone', 0n), 'already voted');

    sim.privateState = createPrivateState({ beneficiarySecretKey: sk.ben[0] });
    await expectRejects(() => sim.call('claimMilestoneCoin', c[0]!.coin.nonce), 'not been approved');

    sim.privateState = createPrivateState({ reviewerSecretKey: sk.r[2] });
    await sim.call('approveMilestone', 0n);
    expect(sim.ledger().milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);

    sim.privateState = createPrivateState({ beneficiarySecretKey: sk.ben[1] });
    await expectRejects(() => sim.call('claimMilestoneCoin', c[0]!.coin.nonce), 'beneficiary');

    sim.privateState = createPrivateState({ beneficiarySecretKey: sk.ben[0] });
    const l = (await sim.call('claimMilestoneCoin', c[0]!.coin.nonce)).ledger;
    expect(l.pot.member(c[0]!.coin.nonce)).toBe(false);
    expect(l.releasedTotal).toBe(100n * U);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);
  });

  it('refunds a failed campaign once, only with the right secret, only after the deadline', async () => {
    const sim = await deploy();
    const a = await contribute(sim, 0, 40n * U);
    await expectRejects(() => sim.call('finalizeFunding'), 'still open');
    sim.at(DEADLINE + 1);
    await expectRejects(() => contribute(sim, 0, 1n * U), 'deadline');
    await sim.call('finalizeFunding');
    expect(sim.ledger().status).toBe(CampaignStatus.FAILED_REFUNDABLE);

    sim.privateState = createPrivateState({ refundSecrets: { [toHex(a.coin.nonce)]: b32() } });
    await expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'does not match');

    sim.privateState = createPrivateState({ refundSecrets: { [toHex(a.coin.nonce)]: a.secret } });
    expect((await sim.call('refundContribution', a.coin.nonce)).ledger.refundedTotal).toBe(40n * U);
    await expectRejects(() => sim.call('refundContribution', a.coin.nonce), 'No such contribution');
  });
});
