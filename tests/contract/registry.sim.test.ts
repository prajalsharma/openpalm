// OpenPalmRegistry in the in-memory simulator: every guard and the full
// lifecycle (register → attest publication → settle → cancel → lock →
// withdraw; suspend / resume / expire; milestone attestations). Also
// PoC Experiment 4 (D4): one contract minting two campaign domains.
//
// What the simulator CANNOT prove (see the report): Zswap balancing. On chain,
// `settle` only succeeds when the pledgers' merged offers consume the minted
// allocation and fund the pay coin, and `cancel` only when the caller really
// spends allocation tokens. Here the circuit runs alone, so we check the
// EFFECTS it declares (shielded mints, contract-addressed outputs, sends),
// not that a counterparty exists.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { Sim, assertNotInPublicState, expectRejects, type CircuitArgs } from '../helpers/sim.js';
import {
  AttestStatus,
  CampaignStatus,
  Contract,
  ledger,
  pureCircuits,
  type Ledger,
} from '../../contracts/managed/OpenPalmRegistry/contract/index.js';
import {
  createRegistryPrivateState,
  registryWitnesses,
  type RegistryPrivateState,
} from '../../contracts/registry-witnesses.js';

const b32 = () => new Uint8Array(randomBytes(32));
const ZERO32 = new Uint8Array(32);
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const pad32 = (s: string) => {
  const out = new Uint8Array(32);
  out.set(new TextEncoder().encode(s));
  return out;
};

const NOW = 1_800_000_000;
const DEADLINE = NOW + 7 * 86400;
/** 1 tUSD in base units (6 decimals). */
const U = 1_000_000n;
const PUBLICATION = 3n;

type RegistrySim = Sim<Contract<RegistryPrivateState>, RegistryPrivateState, Ledger>;

interface Campaign {
  id: Uint8Array;
  meta: Uint8Array;
  fundingColor: Uint8Array;
  priceNum: bigint;
  priceDen: bigint;
  target: bigint;
  maxAlloc: bigint;
  minPledge: bigint;
  maxPledge: bigint;
  selfServe: bigint;
  deadline: number;
  requirePublication: boolean;
  /** settlement fee, basis points (≤ 500) */
  feeBps: bigint;
  sk: { org: Uint8Array; admin: Uint8Array; r: [Uint8Array, Uint8Array, Uint8Array] };
}

const key = (role: string, id: Uint8Array, sk: Uint8Array) => pureCircuits.roleKey(pad32(`openpalm:${role}`), id, sk);

/** Default terms: 2 tUSD per allocation unit, 100 units → 200 tUSD target, self-serve at 150 tUSD. */
const campaign = (over: Partial<Campaign> = {}): Campaign => ({
  id: b32(),
  meta: b32(),
  fundingColor: b32(),
  priceNum: 2n * U,
  priceDen: 1n,
  target: 200n * U,
  maxAlloc: 100n,
  minPledge: 2n * U,
  maxPledge: 50n * U,
  selfServe: 150n * U,
  deadline: DEADLINE,
  requirePublication: true,
  feeBps: 100n,
  sk: { org: b32(), admin: b32(), r: [b32(), b32(), b32()] },
  ...over,
});

type RegisterArgs = CircuitArgs<Contract<RegistryPrivateState>, 'registerCampaign'>;

const registerArgs = (c: Campaign): RegisterArgs =>
  [
    c.id,
    c.meta,
    c.fundingColor,
    c.priceNum,
    c.priceDen,
    c.target,
    c.maxAlloc,
    c.minPledge,
    c.maxPledge,
    c.selfServe,
    BigInt(c.deadline),
    key('organizer', c.id, c.sk.org),
    key('admin', c.id, c.sk.admin),
    c.sk.r.map((s) => key('reviewer', c.id, s)),
    c.requirePublication,
    c.feeBps,
  ] as unknown as RegisterArgs;

interface World {
  sim: RegistrySim;
  salt: Uint8Array;
  adminSk: Uint8Array;
}

async function deploy(adminSk = b32(), salt = b32()): Promise<World> {
  const sim = await Sim.deploy({
    contract: new Contract(registryWitnesses),
    ledger,
    privateState: createRegistryPrivateState({ adminSecretKey: adminSk }),
    args: [salt] as never,
  });
  sim.at(NOW);
  return { sim, salt, adminSk };
}

const as = {
  platform: (w: World) => (w.sim.privateState = createRegistryPrivateState({ adminSecretKey: w.adminSk })),
  campaignAdmin: (w: World, c: Campaign) => (w.sim.privateState = createRegistryPrivateState({ adminSecretKey: c.sk.admin })),
  org: (w: World, c: Campaign) => (w.sim.privateState = createRegistryPrivateState({ organizerSecretKey: c.sk.org })),
  rev: (w: World, c: Campaign, i: 0 | 1 | 2) => (w.sim.privateState = createRegistryPrivateState({ reviewerSecretKey: c.sk.r[i] })),
  nobody: (w: World) => (w.sim.privateState = createRegistryPrivateState()),
};

async function register(w: World, c: Campaign = campaign()): Promise<Campaign> {
  as.platform(w);
  await w.sim.call('registerCampaign', ...registerArgs(c));
  return c;
}

async function approvePublication(w: World, c: Campaign, slots: [0 | 1 | 2, 0 | 1 | 2] = [0, 1]) {
  for (const s of slots) {
    as.rev(w, c, s);
    await w.sim.call('attest', c.id, PUBLICATION, true);
  }
}

/** A registered campaign whose publication two reviewers approved. */
async function live(w: World, c: Campaign = campaign()): Promise<Campaign> {
  await register(w, c);
  await approvePublication(w, c);
  return c;
}

const settleAs = (w: World, c: Campaign, alloc: bigint, pay = (alloc * c.priceNum) / c.priceDen) =>
  w.sim.call('settle', c.id, alloc, pay);

/** floor(vault · feeBps / 10000): the only fee withdraw accepts. */
const feeOf = (w: World, c: Campaign): bigint => {
  const l = w.sim.ledger();
  return l.vault.member(c.id) ? (l.vault.lookup(c.id).value * c.feeBps) / 10000n : 0n;
};

const subj = (c: Campaign, s: bigint) => pureCircuits.subjectKey(c.id, s);
const colorOf = (w: World, c: Campaign) => rawTokenType(pureCircuits.campaignDomain(c.id), w.sim.address);

/** The shielded mints the last call declared: domain (hex) → amount. */
function mintsOfLastCall(w: World): Map<string, bigint> {
  const effects = w.sim.lastContext!.callContext.currentQueryContext.effects as { shieldedMints: Map<string, bigint> };
  return effects.shieldedMints;
}

/** Contract-addressed outputs the last call created (receiveShielded). */
function outputsOfLastCall(w: World): { color: string; value: bigint; toContract: boolean }[] {
  const z = w.sim.lastZswap() as unknown as {
    outputs: { coinInfo: { color: Uint8Array | string; value: bigint }; recipient: { is_left: boolean } }[];
  };
  return z.outputs.map((o) => ({
    color: typeof o.coinInfo.color === 'string' ? o.coinInfo.color : toHex(o.coinInfo.color),
    value: o.coinInfo.value,
    // right<ZswapCoinPublicKey, ContractAddress> = the contract itself.
    toContract: !o.recipient.is_left,
  }));
}

// ───────────────────────────────── constructor ─────────────────────────────────

describe('constructor', () => {
  it('seals the platform admin commitment and starts empty', async () => {
    const w = await deploy();
    const l = w.sim.ledger();
    expect(toHex(l.registrySalt)).toBe(toHex(w.salt));
    expect(toHex(l.platformAdmin)).toBe(toHex(key('admin', w.salt, w.adminSk)));
    expect(l.campaignCount).toBe(0n);
    expect(l.nonceSeq).toBe(0n);
    expect(l.registered.isEmpty()).toBe(true);
    expect(l.vault.isEmpty()).toBe(true);
  });

  it('refuses an empty admin secret', async () => {
    await expect(
      Sim.deploy({
        contract: new Contract(registryWitnesses),
        ledger,
        privateState: createRegistryPrivateState(),
        args: [b32()] as never,
      }),
    ).rejects.toThrow('The platform admin secret must not be empty');
  });

  it('never stores the admin secret', async () => {
    const w = await deploy();
    assertNotInPublicState(w.sim.ledger(), { adminSecret: w.adminSk });
  });
});

// ───────────────────────────────── registerCampaign ─────────────────────────────────

describe('registerCampaign', () => {
  it('stores immutable terms, opens the publication review, starts OPEN', async () => {
    const w = await deploy();
    const c = await register(w);
    const l = w.sim.ledger();
    expect(l.registered.member(c.id)).toBe(true);
    expect(l.campaignCount).toBe(1n);
    expect(toHex(l.metadataCommitment.lookup(c.id))).toBe(toHex(c.meta));
    expect(toHex(l.fundingColor.lookup(c.id))).toBe(toHex(c.fundingColor));
    expect(l.priceNum.lookup(c.id)).toBe(c.priceNum);
    expect(l.priceDen.lookup(c.id)).toBe(c.priceDen);
    expect(l.targetFunding.lookup(c.id)).toBe(c.target);
    expect(l.maxAllocation.lookup(c.id)).toBe(c.maxAlloc);
    expect(l.minPledge.lookup(c.id)).toBe(c.minPledge);
    expect(l.maxPledge.lookup(c.id)).toBe(c.maxPledge);
    expect(l.selfServeThreshold.lookup(c.id)).toBe(c.selfServe);
    expect(l.deadline.lookup(c.id)).toBe(BigInt(c.deadline));
    expect(toHex(l.organizerKey.lookup(c.id))).toBe(toHex(key('organizer', c.id, c.sk.org)));
    expect(toHex(l.campaignAdminKey.lookup(c.id))).toBe(toHex(key('admin', c.id, c.sk.admin)));
    expect(l.reviewerKeys.lookup(c.id).map(toHex)).toEqual(c.sk.r.map((s) => toHex(key('reviewer', c.id, s))));
    expect(l.requirePublicationApproval.lookup(c.id)).toBe(true);
    expect(l.status.lookup(c.id)).toBe(CampaignStatus.OPEN);
    expect(l.suspended.member(c.id)).toBe(false);
    expect(l.sold.lookup(c.id)).toBe(0n);
    expect(l.received.lookup(c.id)).toBe(0n);
    expect(l.settleCount.lookup(c.id)).toBe(0n);
    expect(l.cancelCount.lookup(c.id)).toBe(0n);
    expect(l.vault.member(c.id)).toBe(false);
    // Publication round 1 opened over the metadata commitment.
    const pk = subj(c, PUBLICATION);
    expect(l.attestStatus.lookup(pk)).toBe(AttestStatus.PENDING);
    expect(l.evidenceRound.lookup(pk)).toBe(1n);
    expect(toHex(l.evidenceHash.lookup(pk))).toBe(toHex(c.meta));
    for (const m of [0n, 1n, 2n]) {
      expect(l.attestStatus.lookup(subj(c, m))).toBe(AttestStatus.NONE);
      expect(l.evidenceRound.lookup(subj(c, m))).toBe(0n);
    }
  });

  it('only the platform admin may register (campaign admin and organizer cannot)', async () => {
    const w = await deploy();
    const c = campaign();
    as.campaignAdmin(w, c);
    await expectRejects(() => w.sim.call('registerCampaign', ...registerArgs(c)), 'Only the platform administrator can register a campaign');
    as.org(w, c);
    await expectRejects(() => w.sim.call('registerCampaign', ...registerArgs(c)), 'Only the platform administrator can register a campaign');
    as.nobody(w);
    await expectRejects(() => w.sim.call('registerCampaign', ...registerArgs(c)), 'Only the platform administrator can register a campaign');
    expect(w.sim.ledger().registered.member(c.id)).toBe(false);
  });

  it('rejects a duplicate id', async () => {
    const w = await deploy();
    const c = await register(w);
    await expectRejects(() => register(w, c), 'A campaign with that id already exists');
    expect(w.sim.ledger().campaignCount).toBe(1n);
  });

  it('rejects keys derived from an empty secret', async () => {
    const w = await deploy();
    await expectRejects(() => register(w, campaign({ sk: { org: ZERO32, admin: b32(), r: [b32(), b32(), b32()] } })), 'A role key was derived from an empty secret');
    await expectRejects(() => register(w, campaign({ sk: { org: b32(), admin: ZERO32, r: [b32(), b32(), b32()] } })), 'A role key was derived from an empty secret');
    await expectRejects(() => register(w, campaign({ sk: { org: b32(), admin: b32(), r: [b32(), ZERO32, b32()] } })), 'A role key was derived from an empty secret');
  });

  it('rejects duplicate reviewers', async () => {
    const w = await deploy();
    const r = b32();
    await expectRejects(() => register(w, campaign({ sk: { org: b32(), admin: b32(), r: [r, r, b32()] } })), 'Reviewers must be three distinct identities');
  });

  it('rejects a zero price, target or cap', async () => {
    const w = await deploy();
    await expectRejects(() => register(w, campaign({ priceNum: 0n })), 'The price must be positive');
    await expectRejects(() => register(w, campaign({ priceDen: 0n })), 'The price must be positive');
    await expectRejects(() => register(w, campaign({ target: 0n })), 'The funding target must be positive');
    await expectRejects(() => register(w, campaign({ maxAlloc: 0n })), 'The maximum allocation must be positive');
  });

  it('rejects a cap that cannot reach the target at the price', async () => {
    const w = await deploy();
    // 99 units × 2 tUSD = 198 < 200.
    await expectRejects(() => register(w, campaign({ maxAlloc: 99n })), 'maxAllocation at the price cannot reach the target');
    // Exactly reaching it is fine; exceeding is fine.
    await register(w, campaign({ maxAlloc: 100n }));
    await register(w, campaign({ maxAlloc: 1000n }));
  });

  it('rejects minPledge > maxPledge and a deadline that is not in the future', async () => {
    const w = await deploy();
    await expectRejects(() => register(w, campaign({ minPledge: 10n * U, maxPledge: 5n * U })), 'minPledge exceeds maxPledge');
    await expectRejects(() => register(w, campaign({ deadline: NOW })), 'The deadline must be in the future');
    await expectRejects(() => register(w, campaign({ deadline: NOW - 1 })), 'The deadline must be in the future');
  });

  it('stores no role secret in public state', async () => {
    const w = await deploy();
    const c = await register(w);
    assertNotInPublicState(w.sim.ledger(), {
      organizer: c.sk.org,
      campaignAdmin: c.sk.admin,
      reviewer0: c.sk.r[0],
      reviewer1: c.sk.r[1],
      reviewer2: c.sk.r[2],
      platformAdmin: w.adminSk,
    });
  });
});

// ───────────────────────────────── Experiment 4 (D4): one contract, many colours ─────────────────────────────────

describe('Experiment 4: one registry mints a distinct colour per campaign', () => {
  it('campaignDomain is a pure, id-bound domain and rawTokenType gives a distinct colour per campaign', async () => {
    const w = await deploy();
    const a = campaign();
    const b = campaign();
    const da = pureCircuits.campaignDomain(a.id);
    const db = pureCircuits.campaignDomain(b.id);
    expect(toHex(da)).not.toBe(toHex(db));
    expect(toHex(pureCircuits.campaignDomain(a.id))).toBe(toHex(da)); // deterministic
    expect(colorOf(w, a)).not.toBe(colorOf(w, b));
    // The colour depends on the registry address: a second deployment issues different tokens.
    const w2 = await deploy();
    expect(colorOf(w2, a)).not.toBe(colorOf(w, a));
  });

  it('settle on two campaigns declares mints under two different domains, each for its own amount', async () => {
    const w = await deploy();
    const a = await live(w);
    const b = await live(w, campaign({ priceNum: 1n * U, target: 100n * U, maxAlloc: 100n, selfServe: 0n }));

    as.org(w, a);
    await settleAs(w, a, 10n);
    const ma = mintsOfLastCall(w);
    expect([...ma.entries()]).toEqual([[toHex(pureCircuits.campaignDomain(a.id)), 10n]]);

    as.nobody(w);
    await settleAs(w, b, 7n);
    const mb = mintsOfLastCall(w);
    expect([...mb.entries()]).toEqual([[toHex(pureCircuits.campaignDomain(b.id)), 7n]]);
  });

  it('accounting is isolated per campaign', async () => {
    const w = await deploy();
    const a = await live(w);
    const b = await live(w);
    as.org(w, a);
    await settleAs(w, a, 10n);
    const l = w.sim.ledger();
    expect(l.sold.lookup(a.id)).toBe(10n);
    expect(l.received.lookup(a.id)).toBe(20n * U);
    expect(l.settleCount.lookup(a.id)).toBe(1n);
    expect(l.vault.member(a.id)).toBe(true);
    expect(l.sold.lookup(b.id)).toBe(0n);
    expect(l.received.lookup(b.id)).toBe(0n);
    expect(l.settleCount.lookup(b.id)).toBe(0n);
    expect(l.vault.member(b.id)).toBe(false);
  });

  it('cancel absorbs a coin of exactly the campaign colour (tokenType(campaignDomain(id), self))', async () => {
    const w = await deploy();
    const a = await live(w);
    as.org(w, a);
    await settleAs(w, a, 10n);
    as.nobody(w);
    await w.sim.call('cancel', a.id, 4n, 8n * U, b32());
    const outs = outputsOfLastCall(w);
    // Three outputs: the absorbed allocation (campaign colour, to the contract),
    // the refund (funding colour, to the recipient) and the vault change.
    expect(outs).toHaveLength(3);
    expect(outs).toContainEqual({ color: colorOf(w, a), value: 4n, toContract: true });
    expect(outs).toContainEqual({ color: toHex(a.fundingColor), value: 8n * U, toContract: false });
    expect(outs).toContainEqual({ color: toHex(a.fundingColor), value: 12n * U, toContract: true });
    // No mint on cancel.
    expect(mintsOfLastCall(w).size).toBe(0);
  });
});

// ───────────────────────────────── settle ─────────────────────────────────

describe('settle', () => {
  it('requires the publication approval when the flag is set', async () => {
    const w = await deploy();
    const c = await register(w);
    as.org(w, c);
    await expectRejects(() => settleAs(w, c, 10n), "The campaign's publication has not been approved by two reviewers");
    as.rev(w, c, 0);
    await w.sim.call('attest', c.id, PUBLICATION, true);
    as.org(w, c);
    await expectRejects(() => settleAs(w, c, 10n), "The campaign's publication has not been approved by two reviewers");
    as.rev(w, c, 2);
    await w.sim.call('attest', c.id, PUBLICATION, true);
    as.org(w, c);
    await settleAs(w, c, 10n);
    expect(w.sim.ledger().sold.lookup(c.id)).toBe(10n);
  });

  it('does not require publication approval when the flag is off', async () => {
    const w = await deploy();
    const c = await register(w, campaign({ requirePublication: false }));
    as.org(w, c);
    await settleAs(w, c, 10n);
    expect(w.sim.ledger().sold.lookup(c.id)).toBe(10n);
  });

  it('mints the allocation with no output, receives the pay coin into a fresh vault, counts', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n, 20n * U);
    expect(mintsOfLastCall(w).get(toHex(pureCircuits.campaignDomain(c.id)))).toBe(10n);
    // The only contract-addressed output is the payment, in the funding colour.
    expect(outputsOfLastCall(w)).toEqual([{ color: toHex(c.fundingColor), value: 20n * U, toContract: true }]);
    const l = w.sim.ledger();
    expect(l.sold.lookup(c.id)).toBe(10n);
    expect(l.received.lookup(c.id)).toBe(20n * U);
    expect(l.settleCount.lookup(c.id)).toBe(1n);
    expect(l.nonceSeq).toBe(1n);
    const v = l.vault.lookup(c.id);
    expect(toHex(v.color)).toBe(toHex(c.fundingColor));
    expect(v.value).toBe(20n * U);
    expect(l.status.lookup(c.id)).toBe(CampaignStatus.OPEN);
  });

  it('merges later settlements into the same vault coin', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n);
    const first = w.sim.ledger().vault.lookup(c.id);
    await settleAs(w, c, 5n);
    const l = w.sim.ledger();
    expect(l.vault.size()).toBe(1n);
    const v = l.vault.lookup(c.id);
    expect(v.value).toBe(30n * U);
    expect(toHex(v.nonce)).not.toBe(toHex(first.nonce));
    expect(l.received.lookup(c.id)).toBe(30n * U);
    expect(l.sold.lookup(c.id)).toBe(15n);
    expect(l.settleCount.lookup(c.id)).toBe(2n);
    expect(l.nonceSeq).toBe(2n);
  });

  it('rejects a payment that is not price × allocation (both directions, and fractional prices)', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await expectRejects(() => w.sim.call('settle', c.id, 10n, 20n * U - 1n), 'Payment does not equal price times allocation');
    await expectRejects(() => w.sim.call('settle', c.id, 10n, 20n * U + 1n), 'Payment does not equal price times allocation');
    await expectRejects(() => w.sim.call('settle', c.id, 10n, 0n), 'Payment does not equal price times allocation');
    expect(w.sim.ledger().sold.lookup(c.id)).toBe(0n);
    // price = 1/2 tUSD-base-unit per unit: 4 units ↔ 2 base units.
    const f = await live(w, campaign({ priceNum: 1n, priceDen: 2n, target: 50n, maxAlloc: 100n, selfServe: 0n }));
    as.nobody(w);
    await expectRejects(() => w.sim.call('settle', f.id, 4n, 3n), 'Payment does not equal price times allocation');
    await w.sim.call('settle', f.id, 4n, 2n);
    expect(w.sim.ledger().received.lookup(f.id)).toBe(2n);
  });

  it('rejects a zero allocation', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await expectRejects(() => w.sim.call('settle', c.id, 0n, 0n), 'Nothing to settle');
  });

  it('cannot mint beyond maxAllocation (cap > target case) nor receive beyond the target', async () => {
    const w = await deploy();
    // cap 150 units at 2 tUSD = 300 > target 200: the target binds first.
    const c = await live(w, campaign({ maxAlloc: 150n }));
    as.org(w, c);
    await expectRejects(() => settleAs(w, c, 101n), 'Settlement would exceed the funding target');
    await settleAs(w, c, 100n);
    expect(w.sim.ledger().status.lookup(c.id)).toBe(CampaignStatus.LOCKED);
    // cap == target: the cap check is the first to fire for 101.
    const d = await live(w, campaign({ maxAlloc: 100n }));
    as.org(w, d);
    await expectRejects(() => settleAs(w, d, 101n), 'Settlement would exceed the maximum allocation');
    await settleAs(w, d, 60n);
    await expectRejects(() => settleAs(w, d, 41n), 'Settlement would exceed the maximum allocation');
    await settleAs(w, d, 40n);
    expect(w.sim.ledger().sold.lookup(d.id)).toBe(100n);
  });

  it('below the self-serve threshold only the organizer or an admin may settle; at/after it anyone', async () => {
    const w = await deploy();
    const c = await live(w); // threshold 150 tUSD
    as.nobody(w);
    await expectRejects(() => settleAs(w, c, 10n), 'Below the self-serve threshold only the organizer or an administrator may settle');
    as.rev(w, c, 0);
    await expectRejects(() => settleAs(w, c, 10n), 'Below the self-serve threshold only the organizer or an administrator may settle');
    as.org(w, c);
    await settleAs(w, c, 25n); // 50
    as.platform(w);
    await settleAs(w, c, 25n); // 100
    as.campaignAdmin(w, c);
    await settleAs(w, c, 24n); // 148 < 150
    as.nobody(w);
    await expectRejects(() => settleAs(w, c, 1n), 'Below the self-serve threshold only the organizer or an administrator may settle');
    as.org(w, c);
    await settleAs(w, c, 1n); // 150 == threshold
    as.nobody(w);
    await settleAs(w, c, 10n); // open to anyone now
    expect(w.sim.ledger().received.lookup(c.id)).toBe(170n * U);
  });

  it('a threshold of zero makes settlement self-serve from the start', async () => {
    const w = await deploy();
    const c = await live(w, campaign({ selfServe: 0n }));
    as.nobody(w);
    await settleAs(w, c, 1n);
    expect(w.sim.ledger().sold.lookup(c.id)).toBe(1n);
  });

  it('locks exactly at the target and refuses further settlement', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 99n);
    expect(w.sim.ledger().status.lookup(c.id)).toBe(CampaignStatus.OPEN);
    await settleAs(w, c, 1n);
    expect(w.sim.ledger().status.lookup(c.id)).toBe(CampaignStatus.LOCKED);
    expect(w.sim.ledger().received.lookup(c.id)).toBe(200n * U);
    await expectRejects(() => settleAs(w, c, 1n), 'Campaign is not open for settlement');
  });

  it('rejects after the deadline, while suspended, after expiry, and for an unknown campaign', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    w.sim.at(DEADLINE);
    await expectRejects(() => settleAs(w, c, 1n), 'The funding deadline has passed');
    w.sim.at(NOW);
    as.platform(w);
    await w.sim.call('suspend', c.id);
    as.org(w, c);
    await expectRejects(() => settleAs(w, c, 1n), 'Campaign is suspended');
    as.platform(w);
    await w.sim.call('resume', c.id);
    as.org(w, c);
    await settleAs(w, c, 1n);
    w.sim.at(DEADLINE + 1);
    as.nobody(w);
    await w.sim.call('expire', c.id);
    w.sim.at(DEADLINE - 1); // even if time went back, EXPIRED stays closed
    as.org(w, c);
    await expectRejects(() => settleAs(w, c, 1n), 'Campaign is not open for settlement');
    await expectRejects(() => w.sim.call('settle', b32(), 1n, 2n * U), 'No such campaign');
  });

  it('a failed settle changes nothing', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n);
    const before = JSON.stringify(w.sim.ledger(), (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    await expectRejects(() => settleAs(w, c, 10n, 1n));
    const after = JSON.stringify(w.sim.ledger(), (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    expect(after).toBe(before);
    expect(w.sim.ledger().nonceSeq).toBe(1n);
  });
});

// ───────────────────────────────── cancel ─────────────────────────────────

describe('cancel', () => {
  it('returns allocation for the price, refunds from the vault, writes back the change', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n);
    const recipient = b32();
    as.nobody(w);
    await w.sim.call('cancel', c.id, 4n, 8n * U, recipient);
    const l = w.sim.ledger();
    expect(l.sold.lookup(c.id)).toBe(6n);
    expect(l.received.lookup(c.id)).toBe(12n * U);
    expect(l.cancelCount.lookup(c.id)).toBe(1n);
    expect(l.vault.lookup(c.id).value).toBe(12n * U);
    expect(toHex(l.vault.lookup(c.id).color)).toBe(toHex(c.fundingColor));
    expect(l.nonceSeq).toBe(2n);
    expect(l.status.lookup(c.id)).toBe(CampaignStatus.OPEN);
  });

  it('draining the vault removes the entry; a later settle recreates it', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n);
    as.nobody(w);
    await w.sim.call('cancel', c.id, 10n, 20n * U, b32());
    let l = w.sim.ledger();
    expect(l.vault.member(c.id)).toBe(false);
    expect(l.sold.lookup(c.id)).toBe(0n);
    expect(l.received.lookup(c.id)).toBe(0n);
    await expectRejects(() => w.sim.call('cancel', c.id, 1n, 2n * U, b32()), 'Returned allocation exceeds what was sold');
    as.org(w, c);
    await settleAs(w, c, 3n);
    l = w.sim.ledger();
    expect(l.vault.lookup(c.id).value).toBe(6n * U);
  });

  it('rejects a wrong refund amount, more than sold, zero, and after lock', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n);
    as.nobody(w);
    await expectRejects(() => w.sim.call('cancel', c.id, 4n, 8n * U + 1n, b32()), 'Refund does not equal price times allocation');
    await expectRejects(() => w.sim.call('cancel', c.id, 4n, 7n * U, b32()), 'Refund does not equal price times allocation');
    await expectRejects(() => w.sim.call('cancel', c.id, 11n, 22n * U, b32()), 'Returned allocation exceeds what was sold');
    await expectRejects(() => w.sim.call('cancel', c.id, 0n, 0n, b32()), 'Nothing to return');
    expect(w.sim.ledger().sold.lookup(c.id)).toBe(10n);
    as.org(w, c);
    await settleAs(w, c, 90n);
    expect(w.sim.ledger().status.lookup(c.id)).toBe(CampaignStatus.LOCKED);
    as.nobody(w);
    await expectRejects(() => w.sim.call('cancel', c.id, 1n, 2n * U, b32()), 'Campaign is locked; allocations can no longer be returned');
  });

  it('stays open while suspended and after expiry (the refund path)', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n);
    as.platform(w);
    await w.sim.call('suspend', c.id);
    as.nobody(w);
    await w.sim.call('cancel', c.id, 2n, 4n * U, b32());
    w.sim.at(DEADLINE + 1);
    await w.sim.call('expire', c.id);
    await w.sim.call('cancel', c.id, 3n, 6n * U, b32());
    const l = w.sim.ledger();
    expect(l.status.lookup(c.id)).toBe(CampaignStatus.EXPIRED);
    expect(l.sold.lookup(c.id)).toBe(5n);
    expect(l.received.lookup(c.id)).toBe(10n * U);
    expect(l.cancelCount.lookup(c.id)).toBe(2n);
  });

  it('rejects with an empty vault and for an unknown campaign', async () => {
    const w = await deploy();
    const c = await live(w);
    as.nobody(w);
    await expectRejects(() => w.sim.call('cancel', c.id, 1n, 2n * U, b32()), 'Returned allocation exceeds what was sold');
    await expectRejects(() => w.sim.call('cancel', b32(), 1n, 2n * U, b32()), 'No such campaign');
  });
});

// ───────────────────────────────── withdraw ─────────────────────────────────

describe('withdraw', () => {
  async function locked() {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 100n);
    expect(w.sim.ledger().status.lookup(c.id)).toBe(CampaignStatus.LOCKED);
    return { w, c };
  }

  it('organizer drains the whole vault after lock', async () => {
    const { w, c } = await locked();
    as.org(w, c);
    await w.sim.call('withdraw', c.id, b32(), feeOf(w, c));
    const l = w.sim.ledger();
    expect(l.vault.member(c.id)).toBe(false);
    // received stays the settled total; payout is recorded separately.
    expect(l.received.lookup(c.id)).toBe(200n * U);
    expect(l.withdrawn.lookup(c.id)).toBe(198n * U);
    expect(l.feeTaken.lookup(c.id)).toBe(2n * U);
    expect(l.sold.lookup(c.id)).toBe(100n);
    expect(l.status.lookup(c.id)).toBe(CampaignStatus.LOCKED);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), feeOf(w, c)), 'The campaign vault is empty');
  });

  it('rejects anyone but the organizer (admin, reviewer, nobody)', async () => {
    const { w, c } = await locked();
    as.platform(w);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), feeOf(w, c)), 'Only the campaign organizer can do this');
    as.campaignAdmin(w, c);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), feeOf(w, c)), 'Only the campaign organizer can do this');
    as.rev(w, c, 1);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), feeOf(w, c)), 'Only the campaign organizer can do this');
    as.nobody(w);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), feeOf(w, c)), 'Only the campaign organizer can do this');
    expect(w.sim.ledger().vault.lookup(c.id).value).toBe(200n * U);
  });

  it('rejects before lock, while suspended, after expiry', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 50n);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), feeOf(w, c)), 'Campaign has not reached its target');
    await settleAs(w, c, 50n);
    as.platform(w);
    await w.sim.call('suspend', c.id);
    as.org(w, c);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), feeOf(w, c)), 'Campaign is suspended');
    as.platform(w);
    await w.sim.call('resume', c.id);
    as.org(w, c);
    await w.sim.call('withdraw', c.id, b32(), feeOf(w, c));

    const e = await live(w);
    as.org(w, e);
    await settleAs(w, e, 10n);
    w.sim.at(DEADLINE + 1);
    await w.sim.call('expire', e.id);
    await expectRejects(() => w.sim.call('withdraw', e.id, b32(), feeOf(w, e)), 'Campaign has not reached its target');
  });
});

// ───────────────────────────────── suspend / resume / expire ─────────────────────────────────

describe('suspend, resume, expire', () => {
  it('platform admin or campaign admin may suspend and resume; others may not', async () => {
    const w = await deploy();
    const c = await register(w);
    as.org(w, c);
    await expectRejects(() => w.sim.call('suspend', c.id), 'Only an administrator can do this');
    as.nobody(w);
    await expectRejects(() => w.sim.call('suspend', c.id), 'Only an administrator can do this');
    as.campaignAdmin(w, c);
    await w.sim.call('suspend', c.id);
    expect(w.sim.ledger().suspended.member(c.id)).toBe(true);
    await expectRejects(() => w.sim.call('suspend', c.id), 'Campaign is already suspended');
    as.org(w, c);
    await expectRejects(() => w.sim.call('resume', c.id), 'Only an administrator can do this');
    as.platform(w);
    await w.sim.call('resume', c.id);
    expect(w.sim.ledger().suspended.member(c.id)).toBe(false);
    await expectRejects(() => w.sim.call('resume', c.id), 'Campaign is not suspended');
  });

  it("a campaign admin's secret does not work on another campaign", async () => {
    const w = await deploy();
    const a = await register(w);
    const b = await register(w);
    as.campaignAdmin(w, a);
    await expectRejects(() => w.sim.call('suspend', b.id), 'Only an administrator can do this');
  });

  it('expire: anyone after the deadline, only while OPEN', async () => {
    const w = await deploy();
    const c = await live(w);
    as.nobody(w);
    await expectRejects(() => w.sim.call('expire', c.id), 'The funding deadline has not passed');
    w.sim.at(DEADLINE - 1);
    await expectRejects(() => w.sim.call('expire', c.id), 'The funding deadline has not passed');
    w.sim.at(DEADLINE);
    await w.sim.call('expire', c.id);
    expect(w.sim.ledger().status.lookup(c.id)).toBe(CampaignStatus.EXPIRED);
    await expectRejects(() => w.sim.call('expire', c.id), 'Campaign is not open');

    w.sim.at(NOW);
    const d = await live(w);
    as.org(w, d);
    await settleAs(w, d, 100n);
    w.sim.at(DEADLINE + 1);
    await expectRejects(() => w.sim.call('expire', d.id), 'Campaign is not open');
    await expectRejects(() => w.sim.call('expire', b32()), 'No such campaign');
  });
});

// ───────────────────────────────── attestations ─────────────────────────────────

describe('attestations (accountability, not custody)', () => {
  it('publication: 2-of-3 approvals, one vote per slot per round, non-reviewers rejected', async () => {
    const w = await deploy();
    const c = await register(w);
    const pk = subj(c, PUBLICATION);
    as.org(w, c);
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, true), 'Not an authorized reviewer for this campaign');
    as.nobody(w);
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, true), 'Not an authorized reviewer for this campaign');
    as.rev(w, c, 1);
    await w.sim.call('attest', c.id, PUBLICATION, true);
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, true), 'This reviewer has already voted on this evidence');
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, false), 'This reviewer has already voted on this evidence');
    let l = w.sim.ledger();
    expect(l.approvalCount.lookup(pk)).toBe(1n);
    expect(l.attestStatus.lookup(pk)).toBe(AttestStatus.PENDING);
    const vk = pureCircuits.voteKey(c.id, PUBLICATION, 1n, 1n);
    expect(l.votes.lookup(vk)).toEqual({ subject: 3n, round: 1n, slot: 1n, approve: true });
    as.rev(w, c, 2);
    await w.sim.call('attest', c.id, PUBLICATION, false);
    as.rev(w, c, 0);
    await w.sim.call('attest', c.id, PUBLICATION, true);
    l = w.sim.ledger();
    expect(l.approvalCount.lookup(pk)).toBe(2n);
    expect(l.rejectionCount.lookup(pk)).toBe(1n);
    expect(l.attestStatus.lookup(pk)).toBe(AttestStatus.APPROVED);
    expect(l.votes.size()).toBe(3n);
    // Nothing pending any more.
    as.rev(w, c, 2);
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, true), 'Nothing awaiting review for this subject');
  });

  it('a reviewer of campaign A is not a reviewer of campaign B', async () => {
    const w = await deploy();
    const a = await register(w);
    const b = await register(w);
    as.rev(w, a, 0);
    await expectRejects(() => w.sim.call('attest', b.id, PUBLICATION, true), 'Not an authorized reviewer for this campaign');
  });

  it('two rejections → REJECTED; the organizer resubmits and a new round starts', async () => {
    const w = await deploy();
    const c = await register(w);
    const pk = subj(c, PUBLICATION);
    as.rev(w, c, 0);
    await w.sim.call('attest', c.id, PUBLICATION, false);
    as.rev(w, c, 1);
    await w.sim.call('attest', c.id, PUBLICATION, false);
    expect(w.sim.ledger().attestStatus.lookup(pk)).toBe(AttestStatus.REJECTED);
    as.org(w, c);
    await expectRejects(() => settleAs(w, c, 1n), "The campaign's publication has not been approved by two reviewers");
    const newMeta = b32();
    await w.sim.call('submitEvidence', c.id, PUBLICATION, newMeta);
    let l = w.sim.ledger();
    expect(l.evidenceRound.lookup(pk)).toBe(2n);
    expect(toHex(l.evidenceHash.lookup(pk))).toBe(toHex(newMeta));
    expect(l.approvalCount.lookup(pk)).toBe(0n);
    expect(l.rejectionCount.lookup(pk)).toBe(0n);
    expect(l.attestStatus.lookup(pk)).toBe(AttestStatus.PENDING);
    // Same reviewers vote again in round 2 (new vote keys).
    await approvePublication(w, c, [0, 1]);
    l = w.sim.ledger();
    expect(l.attestStatus.lookup(pk)).toBe(AttestStatus.APPROVED);
    expect(l.votes.member(pureCircuits.voteKey(c.id, PUBLICATION, 2n, 0n))).toBe(true);
    expect(l.votes.size()).toBe(4n);
  });

  it('milestones: organizer-only evidence, in order, with 2-of-3 review; invalid subjects rejected', async () => {
    const w = await deploy();
    const c = await live(w);
    const h = b32();
    as.nobody(w);
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 0n, h), 'Only the campaign organizer can do this');
    as.platform(w);
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 0n, h), 'Only the campaign organizer can do this');
    as.org(w, c);
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 4n, h), 'Invalid subject');
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 1n, h), 'The previous milestone must be approved first');
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 2n, h), 'The previous milestone must be approved first');
    await expectRejects(() => w.sim.call('submitEvidence', b32(), 0n, h), 'No such campaign');
    await w.sim.call('submitEvidence', c.id, 0n, h);
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 0n, h), 'Evidence is already under review or approved');
    let l = w.sim.ledger();
    const k0 = subj(c, 0n);
    expect(toHex(l.evidenceHash.lookup(k0))).toBe(toHex(h));
    expect(l.evidenceRound.lookup(k0)).toBe(1n);
    expect(l.attestStatus.lookup(k0)).toBe(AttestStatus.PENDING);
    as.rev(w, c, 0);
    await expectRejects(() => w.sim.call('attest', c.id, 4n, true), 'Invalid subject');
    await expectRejects(() => w.sim.call('attest', c.id, 1n, true), 'Nothing awaiting review for this subject');
    await w.sim.call('attest', c.id, 0n, true);
    as.rev(w, c, 2);
    await w.sim.call('attest', c.id, 0n, true);
    l = w.sim.ledger();
    expect(l.attestStatus.lookup(k0)).toBe(AttestStatus.APPROVED);
    as.org(w, c);
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 0n, h), 'Evidence is already under review or approved');
    await w.sim.call('submitEvidence', c.id, 1n, b32());
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 2n, b32()), 'The previous milestone must be approved first');
    as.rev(w, c, 1);
    await w.sim.call('attest', c.id, 1n, false);
    as.rev(w, c, 2);
    await w.sim.call('attest', c.id, 1n, false);
    l = w.sim.ledger();
    expect(l.attestStatus.lookup(subj(c, 1n))).toBe(AttestStatus.REJECTED);
    as.org(w, c);
    await w.sim.call('submitEvidence', c.id, 1n, b32());
    expect(w.sim.ledger().evidenceRound.lookup(subj(c, 1n))).toBe(2n);
  });

  it('attestations never move money: vault and totals are untouched by evidence and votes', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 10n);
    const vaultBefore = w.sim.ledger().vault.lookup(c.id);
    await w.sim.call('submitEvidence', c.id, 0n, b32());
    as.rev(w, c, 0);
    await w.sim.call('attest', c.id, 0n, true);
    as.rev(w, c, 1);
    await w.sim.call('attest', c.id, 0n, true);
    const l = w.sim.ledger();
    expect(l.vault.lookup(c.id)).toEqual(vaultBefore);
    expect(l.sold.lookup(c.id)).toBe(10n);
    expect(l.received.lookup(c.id)).toBe(20n * U);
    expect(outputsOfLastCall(w)).toEqual([]);
    expect(mintsOfLastCall(w).size).toBe(0);
  });
});

// ───────────────────────────────── full lifecycle + privacy ─────────────────────────────────

describe('lifecycle', () => {
  it('register → approve publication → settle in batches → cancel → fill → lock → withdraw', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 40n); // 80
    await settleAs(w, c, 35n); // 150 = threshold
    as.nobody(w);
    await settleAs(w, c, 20n); // 190, self-serve
    await w.sim.call('cancel', c.id, 5n, 10n * U, b32()); // 180
    await settleAs(w, c, 10n); // 200 → LOCKED
    let l = w.sim.ledger();
    expect(l.status.lookup(c.id)).toBe(CampaignStatus.LOCKED);
    expect(l.sold.lookup(c.id)).toBe(100n);
    expect(l.received.lookup(c.id)).toBe(200n * U);
    expect(l.vault.lookup(c.id).value).toBe(200n * U);
    expect(l.settleCount.lookup(c.id)).toBe(4n);
    expect(l.cancelCount.lookup(c.id)).toBe(1n);
    await expectRejects(() => w.sim.call('cancel', c.id, 1n, 2n * U, b32()), 'Campaign is locked');
    as.org(w, c);
    await w.sim.call('withdraw', c.id, b32(), feeOf(w, c));
    l = w.sim.ledger();
    expect(l.vault.member(c.id)).toBe(false);
    expect(l.received.lookup(c.id)).toBe(200n * U);
    expect(l.withdrawn.lookup(c.id) + l.feeTaken.lookup(c.id)).toBe(200n * U);
    assertNotInPublicState(l, {
      organizer: c.sk.org,
      campaignAdmin: c.sk.admin,
      reviewer0: c.sk.r[0],
      reviewer1: c.sk.r[1],
      reviewer2: c.sk.r[2],
      platformAdmin: w.adminSk,
    });
  });
});

// ───────────────────────────────── settlement fee (feeBps) ─────────────────────────────────

describe('settlement fee', () => {
  const lockedWith = async (feeBps: bigint) => {
    const w = await deploy();
    const c = await live(w, campaign({ feeBps }));
    as.org(w, c);
    await settleAs(w, c, 100n); // 200 tUSD → LOCKED
    return { w, c };
  };

  it('is fixed at registration and capped at 500 bps', async () => {
    const w = await deploy();
    const c = await register(w, campaign({ feeBps: 500n }));
    expect(w.sim.ledger().feeBps.lookup(c.id)).toBe(500n);
    expect(w.sim.ledger().feeTaken.lookup(c.id)).toBe(0n);
    await expectRejects(() => register(w, campaign({ feeBps: 501n })), 'The settlement fee cannot exceed 500 basis points');
  });

  it('settle and cancel never touch the fee: the vault stays fully refundable until lock', async () => {
    const w = await deploy();
    const c = await live(w, campaign({ feeBps: 500n }));
    as.org(w, c);
    await settleAs(w, c, 10n);
    expect(w.sim.ledger().vault.lookup(c.id).value).toBe(20n * U);
    as.nobody(w);
    await w.sim.call('cancel', c.id, 10n, 20n * U, b32());
    expect(w.sim.ledger().vault.member(c.id)).toBe(false);
    expect(w.sim.ledger().feeVault.isEmpty()).toBe(true);
  });

  it('withdraw routes exactly floor(value·bps/10000) into the platform fee vault', async () => {
    const { w, c } = await lockedWith(100n); // 1% of 200 tUSD = 2 tUSD
    as.org(w, c);
    await w.sim.call('withdraw', c.id, b32(), 2n * U);
    const outs = outputsOfLastCall(w);
    expect(outs).toContainEqual({ color: toHex(c.fundingColor), value: 198n * U, toContract: false });
    expect(outs).toContainEqual({ color: toHex(c.fundingColor), value: 2n * U, toContract: true });
    const l = w.sim.ledger();
    expect(l.feeTaken.lookup(c.id)).toBe(2n * U);
    expect(l.feeVault.lookup(c.fundingColor).value).toBe(2n * U);
    expect(l.feesCollected.lookup(c.fundingColor)).toBe(2n * U);
    expect(l.vault.member(c.id)).toBe(false);
  });

  it('rejects a fee that is too small or too large (organizer cannot skim the platform, nor the reverse)', async () => {
    const { w, c } = await lockedWith(100n);
    as.org(w, c);
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), 2n * U - 1n), 'Fee does not match');
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), 0n), 'Fee does not match');
    await expectRejects(() => w.sim.call('withdraw', c.id, b32(), 2n * U + 1n));
    expect(w.sim.ledger().vault.lookup(c.id).value).toBe(200n * U);
  });

  it('floors: 333 bps of 200 tUSD = 6.66 tUSD exactly; of an odd vault rounds down', async () => {
    const { w, c } = await lockedWith(333n);
    as.org(w, c);
    await w.sim.call('withdraw', c.id, b32(), 6_660_000n);
    expect(w.sim.ledger().feeTaken.lookup(c.id)).toBe(6_660_000n);
    const w2 = await deploy();
    const d = await live(w2, campaign({ feeBps: 7n, priceNum: 1n, priceDen: 1n, target: 1_000_001n, maxAlloc: 1_000_001n, selfServe: 0n }));
    as.nobody(w2);
    await w2.sim.call('settle', d.id, 1_000_001n, 1_000_001n);
    as.org(w2, d);
    // 1_000_001 · 7 / 10000 = 700.0007 → 700
    await expectRejects(() => w2.sim.call('withdraw', d.id, b32(), 701n));
    await w2.sim.call('withdraw', d.id, b32(), 700n);
    expect(w2.sim.ledger().feeTaken.lookup(d.id)).toBe(700n);
  });

  it('a zero-fee campaign pays the organizer in full and leaves no fee coin', async () => {
    const { w, c } = await lockedWith(0n);
    as.org(w, c);
    await w.sim.call('withdraw', c.id, b32(), 0n);
    expect(w.sim.ledger().feeVault.member(c.fundingColor)).toBe(false);
    expect(outputsOfLastCall(w)).toEqual([{ color: toHex(c.fundingColor), value: 200n * U, toContract: false }]);
  });

  it('fees from several campaigns in one colour merge; only the platform admin withdraws them', async () => {
    const w = await deploy();
    const color = b32();
    const a = await live(w, campaign({ fundingColor: color }));
    const b = await live(w, campaign({ fundingColor: color, feeBps: 250n }));
    for (const c of [a, b]) {
      as.org(w, c);
      await settleAs(w, c, 100n);
      await w.sim.call('withdraw', c.id, b32(), feeOf(w, c));
    }
    const l = w.sim.ledger();
    expect(l.feeVault.size()).toBe(1n);
    expect(l.feeVault.lookup(color).value).toBe(2n * U + 5n * U);
    expect(l.feesCollected.lookup(color)).toBe(7n * U);
    as.org(w, a);
    await expectRejects(() => w.sim.call('withdrawFees', color, b32()), 'Only the platform administrator can withdraw fees');
    as.campaignAdmin(w, a);
    await expectRejects(() => w.sim.call('withdrawFees', color, b32()), 'Only the platform administrator can withdraw fees');
    as.platform(w);
    await expectRejects(() => w.sim.call('withdrawFees', b32(), b32()), 'No fees collected in that token');
    await w.sim.call('withdrawFees', color, b32());
    expect(w.sim.ledger().feeVault.member(color)).toBe(false);
    expect(w.sim.ledger().feesCollected.lookup(color)).toBe(0n);
  });
});

// ───────────────────────────────── relayer-safe authorisation ─────────────────────────────────

describe('fee-sponsored relayer: authority comes from role keys, never the submitting wallet', () => {
  const relayer = () => toHex(b32());

  it('a relayer wallet can submit attest / submitEvidence carrying the reviewer / organizer key', async () => {
    const w = await deploy();
    const c = await register(w);
    // Each call comes from a different, unrelated coin public key (the relayer's).
    for (const s of [0, 1] as const) {
      w.sim.as(relayer());
      as.rev(w, c, s);
      await w.sim.call('attest', c.id, PUBLICATION, true);
    }
    expect(w.sim.ledger().attestStatus.lookup(subj(c, PUBLICATION))).toBe(AttestStatus.APPROVED);
    w.sim.as(relayer());
    as.org(w, c);
    await w.sim.call('submitEvidence', c.id, 0n, b32());
    expect(w.sim.ledger().attestStatus.lookup(subj(c, 0n))).toBe(AttestStatus.PENDING);
  });

  it('the relayer alone (its own wallet, no role secret) is refused, whoever it is', async () => {
    const w = await deploy();
    const c = await register(w);
    w.sim.as(relayer());
    as.nobody(w);
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, true), 'Not an authorized reviewer for this campaign');
    await expectRejects(() => w.sim.call('submitEvidence', c.id, 0n, b32()), 'Only the campaign organizer can do this');
    // Even the deployer's / reviewer's own coin public key without the secret gets nothing.
    w.sim.as(toHex(c.sk.r[0]));
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, true), 'Not an authorized reviewer for this campaign');
  });

  it('votes record the reviewer slot, not the submitting wallet', async () => {
    const w = await deploy();
    const c = await register(w);
    const relayerKey = b32();
    w.sim.as(toHex(relayerKey));
    as.rev(w, c, 2);
    await w.sim.call('attest', c.id, PUBLICATION, true);
    const l = w.sim.ledger();
    expect(l.votes.lookup(pureCircuits.voteKey(c.id, PUBLICATION, 1n, 2n)).slot).toBe(2n);
    assertNotInPublicState(l, { relayerWallet: relayerKey, reviewerSecret: c.sk.r[2] });
  });
});

// ───────────────────────────────── attack tests (contract layer) ─────────────────────────────────
// Offer-level attacks (consumed input, same-coin double count across batches,
// replayed offer, stale root) are enforced by the settlement engine and the
// ledger, not this contract: see tests/settlement/engine.test.ts. Here: what the
// contract itself must refuse.

describe('attacks: contract layer', () => {
  it('reviewer key reuse across slots is refused at registration', async () => {
    const w = await deploy();
    const r = b32();
    await expectRejects(() => register(w, campaign({ sk: { org: b32(), admin: b32(), r: [r, b32(), r] } })), 'Reviewers must be three distinct identities');
    await expectRejects(() => register(w, campaign({ sk: { org: b32(), admin: b32(), r: [b32(), r, r] } })), 'Reviewers must be three distinct identities');
  });

  it('one reviewer secret cannot cast two approvals in a round (one slot, one vote)', async () => {
    const w = await deploy();
    const c = await register(w);
    as.rev(w, c, 0);
    await w.sim.call('attest', c.id, PUBLICATION, true);
    w.sim.as(toHex(b32())); // another wallet, same secret
    await expectRejects(() => w.sim.call('attest', c.id, PUBLICATION, true), 'This reviewer has already voted on this evidence');
    expect(w.sim.ledger().attestStatus.lookup(subj(c, PUBLICATION))).toBe(AttestStatus.PENDING);
  });

  it('a reviewer secret reused across two campaigns maps to unrelated keys (no cross-campaign voting)', async () => {
    const w = await deploy();
    const shared = b32();
    const a = await register(w, campaign({ sk: { org: b32(), admin: b32(), r: [shared, b32(), b32()] } }));
    const b = await register(w, campaign({ sk: { org: b32(), admin: b32(), r: [b32(), shared, b32()] } }));
    expect(toHex(key('reviewer', a.id, shared))).not.toBe(toHex(key('reviewer', b.id, shared)));
    as.rev(w, a, 0);
    await w.sim.call('attest', b.id, PUBLICATION, true); // legitimately slot 1 of b
    expect(w.sim.ledger().votes.member(pureCircuits.voteKey(b.id, PUBLICATION, 1n, 1n))).toBe(true);
    expect(w.sim.ledger().votes.member(pureCircuits.voteKey(a.id, PUBLICATION, 1n, 0n))).toBe(false);
  });

  it('settle after suspend is refused for every caller, and nothing is minted', async () => {
    const w = await deploy();
    const c = await live(w, campaign({ selfServe: 0n }));
    as.platform(w);
    await w.sim.call('suspend', c.id);
    for (const who of [() => as.org(w, c), () => as.platform(w), () => as.nobody(w)]) {
      who();
      await expectRejects(() => settleAs(w, c, 1n), 'Campaign is suspended');
    }
    expect(w.sim.ledger().sold.lookup(c.id)).toBe(0n);
    expect(w.sim.ledger().nonceSeq).toBe(0n);
  });

  it('cancel after lock is refused even for a correctly priced return, and the vault is intact', async () => {
    const w = await deploy();
    const c = await live(w);
    as.org(w, c);
    await settleAs(w, c, 100n);
    as.nobody(w);
    await expectRejects(() => w.sim.call('cancel', c.id, 50n, 100n * U, b32()), 'Campaign is locked');
    expect(w.sim.ledger().vault.lookup(c.id).value).toBe(200n * U);
    expect(w.sim.ledger().sold.lookup(c.id)).toBe(100n);
  });

  it('a settle cannot be split to sneak past the cap: the running totals are checked every call', async () => {
    const w = await deploy();
    const c = await live(w, campaign({ selfServe: 0n }));
    as.nobody(w);
    await settleAs(w, c, 99n);
    await expectRejects(() => settleAs(w, c, 2n));
    await settleAs(w, c, 1n);
    await expectRejects(() => settleAs(w, c, 1n), 'Campaign is not open for settlement');
  });

  it('a settle for campaign A cannot draw on or credit campaign B', async () => {
    const w = await deploy();
    const a = await live(w, campaign({ selfServe: 0n }));
    const b = await live(w, campaign({ selfServe: 0n, priceNum: 5n * U }));
    as.nobody(w);
    // B's price applied to A's id is rejected; A's accounting untouched.
    await expectRejects(() => w.sim.call('settle', a.id, 1n, 5n * U), 'Payment does not equal price times allocation');
    await settleAs(w, b, 1n);
    expect(w.sim.ledger().received.lookup(a.id)).toBe(0n);
    expect(w.sim.ledger().received.lookup(b.id)).toBe(5n * U);
  });
});
