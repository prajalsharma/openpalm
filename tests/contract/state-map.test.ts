// mapLedgerToState against real simulator ledger state, plus the JSON
// transport round trip and the server reader's offline error paths.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Sim } from '../helpers/sim.js';
import { Contract, ledger, pureCircuits } from '../../contracts/managed/CampaignEscrow/contract/index.js';
import { createPrivateState, toHex, witnesses } from '../../contracts/witnesses.js';
import { mapLedgerToState, stateFromJson, stateToJson } from '@/lib/midnight/state';
import { readCampaignState } from '@/lib/midnight/server/read-state';
import { getMidnightConfig } from '@/lib/midnight/config';
import { pad32 } from '@/lib/midnight/encoding';

const b32 = () => new Uint8Array(randomBytes(32));
const NOW = 1_800_000_000;
const DEADLINE = NOW + 3600;
const REVIEW_DEADLINE = DEADLINE + 86400;
const U = 1_000_000n;

async function scenario() {
  const id = b32();
  const color = b32();
  const meta = b32();
  const sk = { org: b32(), admin: b32(), r: [b32(), b32(), b32()], ben: [b32(), b32(), b32()] };
  const k = (role: string, s: Uint8Array) => pureCircuits.roleKey(pad32(`openpalm:${role}`), id, s);
  const sim = (await Sim.deploy({
    contract: new Contract(witnesses),
    ledger,
    privateState: createPrivateState(),
    args: [
      id,
      meta,
      color,
      60n * U,
      BigInt(DEADLINE),
      BigInt(REVIEW_DEADLINE),
      [10n * U, 20n * U, 30n * U],
      k('organizer', sk.org),
      k('admin', sk.admin),
      sk.r.map((s) => k('reviewer', s)),
      sk.ben.map((s) => k('beneficiary', s)),
    ],
  })).at(NOW);
  const coins: { coin: { nonce: Uint8Array; color: typeof color; value: bigint }; m: number }[] = [];
  for (const { m, v } of [
    { m: 0, v: 4n * U },
    { m: 0, v: 6n * U },
    { m: 1, v: 20n * U },
    { m: 2, v: 30n * U },
  ]) {
    const coin = { nonce: b32(), color, value: v };
    await sim.call('submitContribution', coin, BigInt(m), pureCircuits.refundKey(coin.nonce, b32()));
    coins.push({ coin, m });
  }
  await sim.call('finalizeFunding');
  const evidence = b32();
  sim.privateState = createPrivateState({ organizerSecretKey: sk.org });
  await sim.call('submitMilestoneEvidence', 0n, evidence);
  sim.privateState = createPrivateState({ reviewerSecretKey: sk.r[2]! });
  await sim.call('rejectMilestone', 0n);
  sim.privateState = createPrivateState({ reviewerSecretKey: sk.r[0]! });
  await sim.call('approveMilestone', 0n);
  sim.privateState = createPrivateState({ reviewerSecretKey: sk.r[1]! });
  await sim.call('approveMilestone', 0n);
  sim.privateState = createPrivateState({ beneficiarySecretKey: sk.ben[0]! });
  await sim.call('claimMilestoneCoin', coins[0]!.coin.nonce);
  return { sim, id, color, meta, sk, k, coins, evidence };
}

describe('mapLedgerToState', () => {
  it('maps every field of a live simulator ledger to the frozen type', async () => {
    const { sim, id, color, meta, sk, k, coins, evidence } = await scenario();
    const s = mapLedgerToState(sim.ledger(), { address: '0xABCDEF', network: 'undeployed', observedAtBlock: 42 });

    expect(s.address).toBe('abcdef');
    expect(s.network).toBe('undeployed');
    expect(s.observedAtBlock).toBe(42);
    expect(s.campaignId).toBe(toHex(id));
    expect(s.metadataCommitment).toBe(toHex(meta));
    expect(s.tokenColor).toBe(toHex(color));
    expect(s.fundingTarget).toBe(60n * U);
    expect(s.deadline).toBe(DEADLINE);
    expect(s.reviewDeadline).toBe(REVIEW_DEADLINE);
    expect(s.organizerKey).toBe(toHex(k('organizer', sk.org)));
    expect(s.adminKey).toBe(toHex(k('admin', sk.admin)));
    expect(s.reviewerKeys).toEqual(sk.r.map((r) => toHex(k('reviewer', r))));
    expect(s.status).toBe('IN_PROGRESS');
    expect(s.totalRaised).toBe(60n * U);
    expect(s.releasedTotal).toBe(4n * U);
    expect(s.refundedTotal).toBe(0n);
    expect(s.contributionCount).toBe(4);

    const [m0, m1, m2] = s.milestones;
    expect(m0).toEqual({
      index: 0,
      allocation: 10n * U,
      raised: 10n * U,
      status: 'APPROVED',
      openCoins: 1,
      evidenceHash: toHex(evidence),
      evidenceRound: 1,
      approvals: 2,
      rejections: 1,
      beneficiaryKey: toHex(k('beneficiary', sk.ben[0]!)),
    });
    expect(m1).toMatchObject({ index: 1, allocation: 20n * U, raised: 20n * U, status: 'LOCKED', openCoins: 1, evidenceHash: null, evidenceRound: 0 });
    expect(m2).toMatchObject({ index: 2, allocation: 30n * U, raised: 30n * U, status: 'LOCKED', openCoins: 1 });

    expect(s.votes).toEqual([
      { milestone: 0, round: 1, slot: 0, approve: true },
      { milestone: 0, round: 1, slot: 1, approve: true },
      { milestone: 0, round: 1, slot: 2, approve: false },
    ]);
    expect(s.pot.map((c) => [c.nonce, c.value, c.milestone])).toEqual(
      coins.slice(1).map((c) => [toHex(c.coin.nonce), c.coin.value, c.m]),
    );
    for (const c of s.pot) expect(typeof c.mtIndex).toBe('bigint');
    expect(s.spent).toEqual([{ nonce: toHex(coins[0]!.coin.nonce), outcome: 'released' }]);

    // All hex fields are lowercase without 0x.
    for (const h of [s.campaignId, s.tokenColor, s.organizerKey, ...s.reviewerKeys, ...s.pot.map((c) => c.nonce)]) {
      expect(h).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('JSON transport round-trips (bigints as strings)', async () => {
    const { sim } = await scenario();
    const s = mapLedgerToState(sim.ledger(), { address: 'aa', network: 'preprod', observedAtBlock: null });
    const wire = JSON.parse(JSON.stringify(stateToJson(s))) as { fundingTarget: unknown; pot: { value: unknown }[] };
    expect(wire.fundingTarget).toBe('60000000');
    expect(typeof wire.pot[0]!.value).toBe('string');
    expect(stateFromJson(wire)).toEqual(s);
  });
});

describe('readCampaignState (offline paths)', () => {
  it('rejects malformed addresses without touching the network', async () => {
    for (const a of ['', 'zz', 'abc', '00'.repeat(31)]) {
      const r = await readCampaignState(a);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('NOT_FOUND');
    }
  });

  it('reports INDEXER_UNAVAILABLE when the indexer is down', async () => {
    const base = getMidnightConfig({ network: 'local' });
    const r = await readCampaignState('11'.repeat(32), {
      config: { ...base, indexer: 'http://127.0.0.1:9/api/v4/graphql', indexerWS: 'ws://127.0.0.1:9/api/v4/graphql/ws' },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('INDEXER_UNAVAILABLE');
  });
});

describe('config', () => {
  it('uses the toolchain.json endpoints', () => {
    expect(getMidnightConfig({ network: 'local' })).toMatchObject({
      networkId: 'undeployed',
      indexer: 'http://127.0.0.1:8088/api/v4/graphql',
      indexerWS: 'ws://127.0.0.1:8088/api/v4/graphql/ws',
      node: 'http://127.0.0.1:9944',
    });
    expect(getMidnightConfig({ network: 'preview' }).indexer).toBe('https://indexer.preview.midnight.network/api/v4/graphql');
  });

  it('appends the Blockfrost project id on preprod, and requires it when asked', () => {
    const prev = process.env.BLOCKFROST_PROJECT_ID;
    try {
      delete process.env.BLOCKFROST_PROJECT_ID;
      expect(() => getMidnightConfig({ network: 'preprod', requireProjectId: true })).toThrow(/BLOCKFROST_PROJECT_ID/);
      expect(getMidnightConfig({ network: 'preprod' }).indexerUsable).toBe(false);
      process.env.BLOCKFROST_PROJECT_ID = 'preprodTEST';
      const c = getMidnightConfig({ network: 'preprod', requireProjectId: true });
      expect(c.indexer).toBe('https://midnight-preprod.blockfrost.io/api/v0?project_id=preprodTEST');
      expect(c.nodeWS).toBe('wss://rpc.midnight-preprod.blockfrost.io?project_id=preprodTEST');
    } finally {
      if (prev === undefined) delete process.env.BLOCKFROST_PROJECT_ID;
      else process.env.BLOCKFROST_PROJECT_ID = prev;
    }
  });
});
