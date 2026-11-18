// Registry reader: the pure mapper against real simulator ledger state, the
// seam-shape compatibility with the offer indexer, and the reader's offline
// error paths (bad address / id, unreachable indexer, unregistered campaign).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/v9';
import type { PublicDataProvider } from '@midnight-ntwrk/midnight-js-types';
import { Sim } from '../helpers/sim.js';
import { Contract, ledger, pureCircuits } from '../../contracts/managed/OpenPalmRegistry/contract/index.js';
import { createRegistryPrivateState, registryWitnesses } from '../../contracts/registry-witnesses.js';
import { allocationColorFor, feeFor, registryRoleKey } from '@/lib/midnight/server/registry-contract';
import { CampaignNotRegistered, mapFeeVaults, mapRegistryChainState, mapRegistryTerms } from '@/lib/midnight/server/registry-state';
import { readCampaignChainState, readCampaignTerms } from '@/lib/midnight/server/read-registry';
import type { CampaignChainState } from '@/lib/offer-indexer/seams';
import type { CampaignTerms } from '@/types/offers';
import { getMidnightConfig } from '@/lib/midnight/config';
import { toHex } from '@/lib/midnight/encoding';

const b32 = () => new Uint8Array(randomBytes(32));
const NOW = 1_800_000_000;
const DEADLINE = NOW + 3600;
const U = 1_000_000n;

async function scenario() {
  const adminSk = b32();
  const salt = b32();
  const sim = (await Sim.deploy({
    contract: new Contract(registryWitnesses),
    ledger,
    privateState: createRegistryPrivateState({ adminSecretKey: adminSk }),
    args: [salt] as never,
  })).at(NOW);
  const id = b32();
  const cid = toHex(id);
  const meta = b32();
  const color = b32();
  const sk = { org: b32(), admin: b32(), r: [b32(), b32(), b32()] };
  await sim.call(
    'registerCampaign',
    id, meta, color, 2n * U, 1n, 200n * U, 100n, 2n * U, 50n * U, 150n * U, BigInt(DEADLINE),
    pureCircuits.roleKey(new TextEncoder().encode('openpalm:organizer'.padEnd(32, '\0')), id, sk.org),
    pureCircuits.roleKey(new TextEncoder().encode('openpalm:admin'.padEnd(32, '\0')), id, sk.admin),
    sk.r.map((s) => pureCircuits.roleKey(new TextEncoder().encode('openpalm:reviewer'.padEnd(32, '\0')), id, s)),
    true,
    100n,
  );
  // A second campaign so vote filtering and isolation are exercised.
  const other = b32();
  const osk = [b32(), b32(), b32()];
  await sim.call('registerCampaign', other, b32(), color, 1n, 1n, 10n, 10n, 0n, 10n, 0n, BigInt(DEADLINE),
    pureCircuits.roleKey(new TextEncoder().encode('openpalm:organizer'.padEnd(32, '\0')), other, b32()),
    pureCircuits.roleKey(new TextEncoder().encode('openpalm:admin'.padEnd(32, '\0')), other, b32()),
    osk.map((s) => pureCircuits.roleKey(new TextEncoder().encode('openpalm:reviewer'.padEnd(32, '\0')), other, s)),
    false, 0n);
  sim.privateState = createRegistryPrivateState({ reviewerSecretKey: osk[2]! });
  await sim.call('attest', other, 3n, false);

  const as = (p: Parameters<typeof createRegistryPrivateState>[0]) => (sim.privateState = createRegistryPrivateState(p));
  as({ reviewerSecretKey: sk.r[0]! });
  await sim.call('attest', id, 3n, true);
  as({ reviewerSecretKey: sk.r[2]! });
  await sim.call('attest', id, 3n, true);
  as({ organizerSecretKey: sk.org });
  await sim.call('settle', id, 60n, 120n * U);
  as({});
  await sim.call('cancel', id, 5n, 10n * U, b32());
  as({ organizerSecretKey: sk.org });
  const evidence = b32();
  await sim.call('submitEvidence', id, 0n, evidence);
  as({ reviewerSecretKey: sk.r[1]! });
  await sim.call('attest', id, 0n, false);
  return { sim, id, cid, meta, color, sk, evidence, other: toHex(other), salt, adminSk };
}

const meta = (address: string) => ({ registryAddress: address, network: 'undeployed' as const, observedAtBlock: 77 });

describe('mapRegistryTerms', () => {
  it('maps every stored term and derives the allocation colour', async () => {
    const s = await scenario();
    const t = mapRegistryTerms(s.sim.ledger(), s.cid.toUpperCase(), meta('0x' + s.sim.address), { symbol: 'OP-CLINIC' });
    expect(t).toMatchObject({
      campaignId: s.cid,
      registryAddress: s.sim.address,
      network: 'undeployed',
      fundingColor: toHex(s.color),
      priceNumerator: 2n * U,
      priceDenominator: 1n,
      targetFunding: 200n * U,
      minPledge: 2n * U,
      maxPledge: 50n * U,
      selfServeThreshold: 150n * U,
      deadline: DEADLINE,
      metadataCommitment: toHex(s.meta),
      feeBps: 100n,
      requirePublicationApproval: true,
      maxAllocation: 100n,
    });
    expect(t.allocation).toEqual({ campaignId: s.cid, color: rawTokenType(pureCircuits.campaignDomain(s.id), s.sim.address), symbol: 'OP-CLINIC', decimals: 0, maxSupply: 100n });
    expect(t.organizerKey).toBe(registryRoleKey('organizer', s.cid, s.sk.org));
    expect(t.adminKey).toBe(registryRoleKey('admin', s.cid, s.sk.admin));
    expect(t.reviewerKeys).toEqual(s.sk.r.map((r) => registryRoleKey('reviewer', s.cid, r)));
    // Assignable to the frozen CampaignTerms type.
    const frozen: CampaignTerms = t;
    expect(frozen.allocation.color).toBe(allocationColorFor(s.sim.address, s.cid));
  });

  it('defaults the symbol and throws for an unregistered campaign', async () => {
    const s = await scenario();
    expect(mapRegistryTerms(s.sim.ledger(), s.cid, meta(s.sim.address)).allocation.symbol).toBe(`OP-${s.cid.slice(0, 6).toUpperCase()}`);
    expect(() => mapRegistryTerms(s.sim.ledger(), toHex(b32()), meta(s.sim.address))).toThrow(CampaignNotRegistered);
  });
});

describe('mapRegistryChainState', () => {
  it('maps totals, status, vault and attestations of one campaign only', async () => {
    const s = await scenario();
    const c = mapRegistryChainState(s.sim.ledger(), s.cid, meta(s.sim.address));
    expect(c).toMatchObject({
      campaignId: s.cid,
      registryAddress: s.sim.address,
      status: 'OPEN',
      locked: false,
      expired: false,
      suspended: false,
      sold: 55n,
      received: 110n * U,
      settledAllocation: 55n,
      settledFunding: 110n * U,
      vaultValue: 110n * U,
      settleCount: 1,
      cancelCount: 1,
      feeBps: 100n,
      feeTaken: 0n,
      withdrawn: 0n,
      attestations: [],
      observedAtBlock: 77,
    });
    expect(c.subjects).toEqual([
      { subject: 'publication', status: 'APPROVED', round: 1, approvals: 2, rejections: 0, evidenceHash: toHex(s.meta) },
      { subject: 0, status: 'PENDING', round: 1, approvals: 0, rejections: 1, evidenceHash: toHex(s.evidence) },
      { subject: 1, status: 'NONE', round: 0, approvals: 0, rejections: 0, evidenceHash: null },
      { subject: 2, status: 'NONE', round: 0, approvals: 0, rejections: 0, evidenceHash: null },
    ]);
    // The other campaign's vote is not included.
    expect(c.votes).toEqual([
      { subject: 'publication', round: 1, slot: 0, approve: true },
      { subject: 'publication', round: 1, slot: 2, approve: true },
      { subject: 0, round: 1, slot: 1, approve: false },
    ]);
    expect(c.evidenceHashes).toEqual({ publication: toHex(s.meta), milestones: [toHex(s.evidence), null, null] });
    // Satisfies the offer-indexer seam's CampaignChainState.
    const seam: CampaignChainState = c;
    expect(seam.settledFunding).toBe(110n * U);
  });

  it('after lock and withdraw: locked, vault empty, settled total preserved, fee split recorded', async () => {
    const s = await scenario();
    s.sim.privateState = createRegistryPrivateState({ organizerSecretKey: s.sk.org });
    await s.sim.call('settle', s.id, 45n, 90n * U); // 200 → LOCKED
    let c = mapRegistryChainState(s.sim.ledger(), s.cid, meta(s.sim.address));
    expect(c).toMatchObject({ status: 'LOCKED', locked: true, vaultValue: 200n * U });
    const fee = feeFor(c.vaultValue, c.feeBps);
    expect(fee).toBe(2n * U);
    await s.sim.call('withdraw', s.id, b32(), fee);
    c = mapRegistryChainState(s.sim.ledger(), s.cid, meta(s.sim.address));
    expect(c).toMatchObject({ locked: true, vaultValue: 0n, settledFunding: 200n * U, feeTaken: 2n * U, withdrawn: 198n * U });
    expect(mapFeeVaults(s.sim.ledger())).toEqual([{ color: toHex(s.color), vaultValue: 2n * U, collected: 2n * U }]);
  });

  it('reports suspended and expired', async () => {
    const s = await scenario();
    s.sim.privateState = createRegistryPrivateState({ adminSecretKey: s.adminSk });
    await s.sim.call('suspend', s.id);
    expect(mapRegistryChainState(s.sim.ledger(), s.cid, meta(s.sim.address)).suspended).toBe(true);
    s.sim.at(DEADLINE);
    await s.sim.call('expire', s.id);
    expect(mapRegistryChainState(s.sim.ledger(), s.cid, meta(s.sim.address))).toMatchObject({ status: 'EXPIRED', expired: true, locked: false });
  });
});

describe('read-registry (offline paths)', () => {
  const config = { ...getMidnightConfig({ network: 'local' }), indexer: 'http://127.0.0.1:1/graphql' };
  const neverCalled = { queryContractState: async () => { throw new Error('should not be called'); } } as unknown as PublicDataProvider;

  it('rejects malformed addresses and ids without any network call', async () => {
    const t = await readCampaignTerms('xyz', '00'.repeat(32), { config, provider: neverCalled });
    expect(t).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const c = await readCampaignChainState('00'.repeat(32), 'nope', { config, provider: neverCalled });
    expect(c).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('an unreachable indexer is INDEXER_UNAVAILABLE, never fabricated state', async () => {
    const r = await readCampaignChainState('00'.repeat(32), '11'.repeat(32), { config, provider: neverCalled });
    expect(r).toMatchObject({ ok: false, error: { code: 'INDEXER_UNAVAILABLE' } });
  });
});
