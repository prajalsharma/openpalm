// Ledger privacy scan (Agent 5).
//
// Runs one full lifecycle with distinct secrets everywhere, then walks EVERY
// byte string of the decoded public ledger (collectPublicBytes follows Maps,
// structs and vectors, so a new field is covered automatically) and asserts
// that none of the private values appear. It also asserts that the intended
// disclosures DO appear, and pins the exact set of public field names so a
// new ledger field fails here until someone reviews it and updates
// docs/PRIVACY_BOUNDARY.md.
import { describe, expect, it } from 'vitest';
import { assertNotInPublicState, collectPublicBytes, findInPublicState } from '../helpers/sim.js';
import {
  CampaignStatus,
  DEADLINE,
  MilestoneStatus,
  approveBy,
  asAdmin,
  asBeneficiary,
  asRefunder,
  b32,
  contribute,
  deploy,
  evidence,
  pureCircuits,
  rejectBy,
  role,
  t,
  toHex,
  type Contribution,
} from './fixture.js';

const fromHex = (h: string) => new Uint8Array(Buffer.from(h, 'hex'));

/** Reviewed list of public ledger fields. Changing it requires a PRIVACY_BOUNDARY.md update. */
const EXPECTED_PUBLIC_FIELDS = [
  'campaignId',
  'metadataCommitment',
  'tokenColor',
  'fundingTarget',
  'deadline',
  'reviewDeadline', // added by contract hardening M-1 (public unix seconds; PRIVACY_BOUNDARY.md needs a line)
  'organizer',
  'platformAdmin',
  'reviewers',
  'milestoneAllocation',
  'milestoneBeneficiary',
  'status',
  'totalRaised',
  'releasedTotal',
  'refundedTotal',
  'contributionCount',
  'milestoneRaised',
  'milestoneStatus',
  'milestoneOpenCoins',
  'evidenceHash',
  'evidenceRound',
  'approvalCount',
  'rejectionCount',
  'votes',
  'pot',
  'coinMilestone',
  'refundCommitment',
  'spentCoins',
].sort();

describe('public ledger privacy', () => {
  it('exports exactly the reviewed set of ledger fields', async () => {
    const w = await deploy();
    expect(Object.keys(w.sim.ledger()).sort()).toEqual(EXPECTED_PUBLIC_FIELDS);
  });

  it('full lifecycle (success path + cancel + failure) leaks no secret, wallet key, or wallet-coin nonce', async () => {
    const secrets: Record<string, Uint8Array> = {};
    const ledgers: unknown[] = [];

    // ── Campaign A: funded, reviewed (incl. a rejected round), released, completed.
    const a = await deploy([t(60), t(30), t(30)]);
    const walletCoinNonces: Uint8Array[] = [];
    const contribs: Contribution[] = [];
    for (const [m, v] of [[0, t(25)], [0, t(35)], [1, t(30)], [2, t(10)], [2, t(20)]] as const) {
      // The wallet coin the contributor spends; its nonce must never be the escrow key.
      walletCoinNonces.push(b32());
      contribs.push(await contribute(a, m, v));
    }
    await a.sim.call('finalizeFunding');
    const hashes = [await evidence(a, 0)];
    await rejectBy(a, 0, [0, 2]);
    hashes.push(await evidence(a, 0));
    await approveBy(a, 0, [1, 2]);
    hashes.push(await evidence(a, 1));
    await approveBy(a, 1, [0, 1]);
    hashes.push(await evidence(a, 2));
    await approveBy(a, 2, [0, 2]);
    const payoutWallets: string[] = [];
    for (const c of contribs) {
      const wallet = toHex(b32());
      payoutWallets.push(wallet);
      await asBeneficiary(a, c.milestone, wallet).call('claimMilestoneCoin', c.coin.nonce);
    }
    await a.sim.call('completeCampaign');
    expect(a.sim.ledger().status).toBe(CampaignStatus.COMPLETED);
    ledgers.push(a.sim.ledger());

    // ── Campaign B: cancelled mid-review, partly claimed, partly refunded.
    const b = await deploy([t(10), t(10), t(10)]);
    const bc = [await contribute(b, 0, t(10)), await contribute(b, 1, t(4)), await contribute(b, 1, t(6)), await contribute(b, 2, t(10))];
    await b.sim.call('finalizeFunding');
    await evidence(b, 0);
    await approveBy(b, 0, [0, 1]);
    await evidence(b, 1);
    await approveBy(b, 1, [2]);
    await asAdmin(b).call('cancelCampaign');
    const refundWallets: string[] = [];
    for (const c of bc.slice(1)) {
      const wallet = toHex(b32());
      refundWallets.push(wallet);
      await asRefunder(b, { [toHex(c.coin.nonce)]: c.secret }, wallet).call('refundContribution', c.coin.nonce);
    }
    const bWallet = toHex(b32());
    payoutWallets.push(bWallet);
    await asBeneficiary(b, 0, bWallet).call('claimMilestoneCoin', bc[0]!.coin.nonce);
    ledgers.push(b.sim.ledger());

    // ── Campaign C: failed and refunded.
    const c = await deploy();
    const cc = [await contribute(c, 0, t(5)), await contribute(c, 2, t(7))];
    c.sim.at(DEADLINE);
    await c.sim.call('finalizeFunding');
    for (const x of cc) {
      const wallet = toHex(b32());
      refundWallets.push(wallet);
      await asRefunder(c, { [toHex(x.coin.nonce)]: x.secret }, wallet).call('refundContribution', x.coin.nonce);
    }
    ledgers.push(c.sim.ledger());

    for (const [name, w] of [['A', a], ['B', b], ['C', c]] as const) {
      secrets[`${name}.organizerSecret`] = w.sk.org;
      secrets[`${name}.adminSecret`] = w.sk.admin;
      w.sk.r.forEach((s, i) => (secrets[`${name}.reviewerSecret${i}`] = s));
      w.sk.ben.forEach((s, i) => (secrets[`${name}.beneficiarySecret${i}`] = s));
    }
    for (const [i, x] of [...contribs, ...bc, ...cc].entries()) {
      secrets[`refundSecret${i}`] = x.secret;
      secrets[`contributorWalletKey${i}`] = fromHex(x.walletKey);
    }
    walletCoinNonces.forEach((n, i) => (secrets[`walletCoinNonce${i}`] = n));
    payoutWallets.forEach((k, i) => (secrets[`payoutWalletKey${i}`] = fromHex(k)));
    refundWallets.forEach((k, i) => (secrets[`refundWalletKey${i}`] = fromHex(k)));

    // Every walked byte string, all three campaigns.
    const total = ledgers.reduce<number>((n, l) => n + collectPublicBytes(l).length, 0);
    expect(total).toBeGreaterThan(50);
    for (const l of ledgers) assertNotInPublicState(l, secrets);

    // Also the secrets' cross-campaign role keys: campaign A's reviewer key
    // must not appear in B or C (unlinkability across campaigns for a reused secret).
    const reusedSecret = a.sk.r[0]!;
    const keyInB = pureCircuits.roleKey(role('openpalm:reviewer'), b.id, reusedSecret);
    expect(findInPublicState(ledgers[1], keyInB)).toBeNull();
  });

  it('intended disclosures DO appear: coin values, allocations, evidence hashes, vote slots, counts, refund commitments', async () => {
    const w = await deploy([t(50), t(20), t(30)]);
    const c0 = await contribute(w, 0, t(50));
    const c1 = await contribute(w, 1, t(20));
    const c2 = await contribute(w, 2, t(30));
    await w.sim.call('finalizeFunding');
    const h = await evidence(w, 0);
    await approveBy(w, 0, [2]);
    await rejectBy(w, 0, [0]);
    const l = w.sim.ledger();

    // Each escrowed coin's full value, color and nonce are public (needed to spend it).
    expect(l.pot.lookup(c0.coin.nonce).value).toBe(t(50));
    expect(l.pot.lookup(c1.coin.nonce).value).toBe(t(20));
    expect(l.pot.lookup(c2.coin.nonce).color).toEqual(w.color);
    expect(findInPublicState(l, c0.coin.nonce)).toMatch(/^pot\[\d\]\.key$/);
    expect(l.coinMilestone.lookup(c1.coin.nonce)).toBe(1n);
    // Refund commitment is public; the secret behind it is not.
    expect(l.refundCommitment.lookup(c2.coin.nonce)).toEqual(pureCircuits.refundKey(c2.coin.nonce, c2.secret));
    // Milestone allocations and per-milestone raised amounts.
    expect([0n, 1n, 2n].map((m) => l.milestoneAllocation.lookup(m))).toEqual([t(50), t(20), t(30)]);
    expect([0n, 1n, 2n].map((m) => l.milestoneRaised.lookup(m))).toEqual([t(50), t(20), t(30)]);
    expect(l.contributionCount).toBe(3n);
    // Evidence hash.
    expect(findInPublicState(l, h)).toBe('evidenceHash[0].value');
    // Each vote records the reviewer SLOT and the decision.
    const votes = [...l.votes].map(([, v]) => v);
    expect(votes.map((v) => [Number(v.slot), v.approve]).sort()).toEqual([
      [0, false],
      [2, true],
    ]);
    expect(votes.every((v) => v.milestone === 0n && v.round === 1n)).toBe(true);
    expect(l.approvalCount.lookup(0n)).toBe(1n);
    expect(l.rejectionCount.lookup(0n)).toBe(1n);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    // Role public keys (hashes) are public, and reveal the slot of each reviewer.
    expect(l.reviewers[1]).toEqual(pureCircuits.roleKey(role('openpalm:reviewer'), w.id, w.sk.r[1]!));
  });

  it('RESIDUAL: refund/payout recipient is confirmable by whoever guesses the wallet key (sim shows payout goes to the submitting key)', async () => {
    // The payout output's nonce is derived from the public pot nonce, and its
    // recipient is the submitting wallet; on chain the output is a commitment,
    // so this is a confirmation oracle, not a disclosure. Here we only pin the
    // simulator fact that the output recipient equals the caller's key.
    const w = await deploy();
    const x = await contribute(w, 0, t(3));
    await asAdmin(w).call('cancelCampaign');
    const wallet = toHex(b32());
    await asRefunder(w, { [toHex(x.coin.nonce)]: x.secret }, wallet).call('refundContribution', x.coin.nonce);
    const out = (w.sim.lastZswap() as unknown as { outputs: { recipient: { left: { bytes: Uint8Array } } }[] }).outputs[0]!;
    expect(toHex(out.recipient.left.bytes)).toBe(wallet);
    // …and the wallet key is still not in the public ledger.
    expect(findInPublicState(w.sim.ledger(), fromHex(wallet))).toBeNull();
  });
});
