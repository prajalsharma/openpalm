// OpenPalm devnet acceptance flow (real node + indexer + proof server + four
// headless wallets, exactly as the private-tip-jar devnet test builds them).
//
//   npm run compile:contracts && npm run env:up
//   MIDNIGHT_NETWORK=local npx vitest run --config tests/devnet/vitest.config.ts
//
// Wallets: local → public genesis seeds. Remote → MIDNIGHT_<NET>_<ROLE>_SEED or
// _MNEMONIC for ROLE in ADMIN, CONTRIBUTOR_A, CONTRIBUTOR_B, BENEFICIARY.
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deployContract, submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import { encodeCoinPublicKey, encodeShieldedCoinInfo } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { createShieldedCoinInfo, rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/v9';
import type { FinalizedTxRecord as FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';
import { findInPublicState } from '../helpers/sim.js';
import {
  CampaignStatus,
  MilestoneStatus,
  ledger as escrowLedger,
  pureCircuits,
  type Ledger,
} from '../../contracts/managed/CampaignEscrow/contract/index.js';
import { ledger as tokenLedger } from '../../contracts/managed/MockShieldedUSD/contract/index.js';
import { createPrivateState, type CampaignPrivateState } from '../../contracts/witnesses.js';
import { getNetworkName } from '@/lib/midnight/config';
import { ESCROW_PRIVATE_STATE_ID } from '@/lib/midnight/contracts';
import { constructorArgs } from '@/lib/midnight/deploy-params';
import { TUSD_DOMAIN, fromHex, pad32, toHex } from '@/lib/midnight/encoding';
import { mapLedgerToState } from '@/lib/midnight/state';
import { NodeCompiledEscrow, NodeCompiledToken } from '@/lib/midnight/node/contracts';
import { ESCROW_ZK_DIR, TOKEN_ZK_DIR, makeLogger, openNodeSession, type NodeProviders, type NodeSession } from '@/lib/midnight/node/session';
import { LOCAL_SEEDS, resolveSecret, type WalletSecret } from '@/lib/midnight/node/wallet';
import { runtimeState } from '../../src/lib/midnight/handles';

const network = getNetworkName();
const logger = makeLogger();
const b32 = () => new Uint8Array(randomBytes(32));

type RoleName = 'ADMIN' | 'CONTRIBUTOR_A' | 'CONTRIBUTOR_B' | 'BENEFICIARY';
const LOCAL_ROLE: Record<RoleName, keyof typeof LOCAL_SEEDS> = {
  ADMIN: 'ALICE',
  CONTRIBUTOR_A: 'BOB',
  CONTRIBUTOR_B: 'CHARLIE',
  BENEFICIARY: 'DAVE',
};
const secretFor = (r: RoleName): WalletSecret =>
  network === 'local' ? { kind: 'seed', value: LOCAL_SEEDS[LOCAL_ROLE[r]] } : resolveSecret(network, 'ALICE', `MIDNIGHT_${network.toUpperCase()}_${r}`);

// Role secrets: kept in test memory only (the app keeps them in the device vault).
const sk = { org: b32(), admin: b32(), r: [b32(), b32(), b32()], ben: [b32(), b32(), b32()] };
/** 1 tUSD = 1,000,000 base units (contract minimum contribution). */
const U = 1_000_000n;
const MINT = 100n * U;

interface Party {
  s: NodeSession;
  escrow: NodeProviders;
  token: NodeProviders;
}

describe(`OpenPalm acceptance flow (${network})`, () => {
  let admin: Party;
  let A: Party;
  let B: Party;
  let ben: Party;
  let tokenAddress: string;
  let colorHex: string;
  let campaign1: string;
  let campaignId1: Uint8Array;
  const walletNonces: { label: string; bytes: Uint8Array }[] = [];
  const contributions: { who: 'A' | 'B'; m: number; nonce: Uint8Array; secret: Uint8Array; value: bigint }[] = [];

  const open = async (r: RoleName): Promise<Party> => {
    const s = await openNodeSession({ secret: secretFor(r), logger });
    return { s, escrow: s.providers(ESCROW_ZK_DIR), token: s.providers(TOKEN_ZK_DIR) };
  };

  const balance = async (p: Party) => (await p.s.wallet.wallet.waitForSyncedState()).shielded.balances[colorHex] ?? 0n;
  const waitBalance = async (p: Party, want: (b: bigint) => boolean) => {
    const deadline = Date.now() + 300_000;
    for (;;) {
      const b = await balance(p);
      if (want(b)) return b;
      if (Date.now() > deadline) throw new Error(`balance stuck at ${b}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  };
  const recordWalletNonces = async (p: Party, label: string) => {
    const st = await p.s.wallet.wallet.waitForSyncedState();
    for (const c of st.shielded.availableCoins) {
      if (c.coin.type === colorHex) walletNonces.push({ label: `${label} wallet coin nonce`, bytes: fromHex(c.coin.nonce) });
    }
  };

  const readLedger = async (address: string): Promise<Ledger> => {
    const st = await admin.escrow.publicDataProvider.queryContractState(address);
    expect(st).not.toBeNull();
    return escrowLedger(runtimeState(st).data);
  };

  const call = async (
    p: Party,
    address: string,
    circuitId: string,
    args: unknown[],
    ps: Partial<CampaignPrivateState> = {},
  ): Promise<FinalizedTxData> => {
    await p.escrow.privateStateProvider.forContract(address).set(ESCROW_PRIVATE_STATE_ID, createPrivateState(ps));
    const out = await submitCallTx(p.escrow, {
      compiledContract: NodeCompiledEscrow,
      contractAddress: address,
      privateStateId: ESCROW_PRIVATE_STATE_ID,
      circuitId,
      args,
    } as never);
    return (out as { public: FinalizedTxData }).public;
  };

  const contribute = async (p: Party, who: 'A' | 'B', address: string, m: number, value: bigint) => {
    // Fresh coin: random nonce, never a wallet coin's nonce.
    const coin = encodeShieldedCoinInfo(createShieldedCoinInfo(colorHex, value));
    const secret = b32();
    const tx = await call(p, address, 'submitContribution', [coin, BigInt(m), pureCircuits.refundKey(coin.nonce, secret)]);
    contributions.push({ who, m, nonce: coin.nonce, secret, value });
    logger.info(`${who} contributed ${value} to milestone ${m} (tx ${tx.txId})`);
    return { coin, secret, tx };
  };

  const deployCampaign = async (alloc: [bigint, bigint, bigint], deadline: number, reviewDeadline = deadline + 3600) => {
    const id = b32();
    const k = (role: string, s: Uint8Array) => toHex(pureCircuits.roleKey(pad32(`openpalm:${role}`), id, s));
    const params = {
      campaignId: toHex(id),
      metadataCommitment: toHex(b32()),
      tokenColor: colorHex,
      fundingTarget: alloc[0] + alloc[1] + alloc[2],
      deadline,
      reviewDeadline,
      allocations: alloc,
      organizerKey: k('organizer', sk.org),
      adminKey: k('admin', sk.admin),
      reviewerKeys: sk.r.map((s) => k('reviewer', s)) as [string, string, string],
      beneficiaryKeys: sk.ben.map((s) => k('beneficiary', s)) as [string, string, string],
    };
    const deployed = await deployContract(admin.escrow, {
      compiledContract: NodeCompiledEscrow,
      privateStateId: ESCROW_PRIVATE_STATE_ID,
      initialPrivateState: createPrivateState({ adminSecretKey: sk.admin }),
      args: constructorArgs(params),
    } as never);
    const pub = (deployed as { deployTxData: { public: FinalizedTxData & { contractAddress: string } } }).deployTxData.public;
    logger.info(`campaign deployed at ${pub.contractAddress} (tx ${pub.txId}, block ${pub.blockHeight})`);
    return { address: pub.contractAddress, id };
  };

  const latestBlockTimeSecs = async (): Promise<number> => {
    const res = await fetch(admin.s.config.indexer, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ block { timestamp } }' }),
    });
    const body = (await res.json()) as { data?: { block?: { timestamp?: number } } };
    const ts = body.data?.block?.timestamp;
    if (typeof ts !== 'number') throw new Error('indexer has no block timestamp');
    return Math.floor(ts / 1000);
  };

  beforeAll(async () => {
    admin = await open('ADMIN');
    A = await open('CONTRIBUTOR_A');
    B = await open('CONTRIBUTOR_B');
    ben = await open('BENEFICIARY');
  });

  afterAll(async () => {
    for (const p of [admin, A, B, ben]) if (p) await p.s.stop();
  });

  it('1. deploys tUSD', async () => {
    const deployed = await deployContract(admin.token, { compiledContract: NodeCompiledToken } as never);
    tokenAddress = (deployed as { deployTxData: { public: { contractAddress: string } } }).deployTxData.public.contractAddress;
    colorHex = rawTokenType(pad32(TUSD_DOMAIN), tokenAddress);
    logger.info(`tUSD at ${tokenAddress}, color ${colorHex}`);
  });

  it('2. mints tUSD to two contributors', async () => {
    for (const p of [A, B]) {
      const cpk = p.s.wallet.getCoinPublicKey();
      await submitCallTx(admin.token, {
        compiledContract: NodeCompiledToken,
        contractAddress: tokenAddress,
        circuitId: 'mint',
        args: [{ bytes: encodeCoinPublicKey(cpk) }, MINT, b32()],
        additionalCoinEncPublicKeyMappings: new Map([[cpk, p.s.wallet.getEncryptionPublicKey()]]),
      } as never);
    }
    const st = await admin.token.publicDataProvider.queryContractState(tokenAddress);
    expect(tokenLedger(runtimeState(st).data).mintCount).toBe(2n);
    expect(await waitBalance(A, (b) => b === MINT)).toBe(MINT);
    expect(await waitBalance(B, (b) => b === MINT)).toBe(MINT);
    await recordWalletNonces(A, 'A minted');
    await recordWalletNonces(B, 'B minted');
  });

  it('3-4. deploys a campaign bound to three reviewer identities', async () => {
    const now = await latestBlockTimeSecs();
    const c = await deployCampaign([30n * U, 20n * U, 10n * U], now + 24 * 3600);
    campaign1 = c.address;
    campaignId1 = c.id;
    const s = mapLedgerToState(await readLedger(campaign1), { address: campaign1, network: admin.s.config.networkId, observedAtBlock: null });
    expect(s.status).toBe('FUNDING');
    expect(s.reviewerKeys).toHaveLength(3);
    expect(s.campaignId).toBe(toHex(campaignId1));
    expect(s.tokenColor).toBe(colorHex);
  });

  it('5-6. A and B contribute fresh coins; wallets pay and take change', async () => {
    await contribute(A, 'A', campaign1, 0, 30n * U);
    await waitBalance(A, (b) => b === MINT - 30n * U);
    await contribute(B, 'B', campaign1, 1, 20n * U);
    await waitBalance(B, (b) => b === MINT - 20n * U);
    await contribute(A, 'A', campaign1, 2, 10n * U);
    await waitBalance(A, (b) => b === MINT - 40n * U);
    await recordWalletNonces(A, 'A change');
    await recordWalletNonces(B, 'B change');
  });

  it('7. public state holds no contributor coin public key or wallet coin nonce', async () => {
    const l = await readLedger(campaign1);
    const secrets = [
      { label: 'A coin public key', bytes: encodeCoinPublicKey(A.s.wallet.getCoinPublicKey()) },
      { label: 'B coin public key', bytes: encodeCoinPublicKey(B.s.wallet.getCoinPublicKey()) },
      ...walletNonces,
      ...contributions.map((c) => ({ label: `${c.who} refund secret`, bytes: c.secret })),
      { label: 'organizer secret', bytes: sk.org },
      ...sk.r.map((s, i) => ({ label: `reviewer ${i} secret`, bytes: s })),
    ];
    expect(walletNonces.length).toBeGreaterThan(0);
    for (const s of secrets) expect(findInPublicState(l, s.bytes), s.label).toBeNull();
  });

  it('8. pot shows public coin values per milestone; funding finalizes', async () => {
    let s = mapLedgerToState(await readLedger(campaign1), { address: campaign1, network: admin.s.config.networkId, observedAtBlock: null });
    logger.info(`pot: ${s.pot.map((c) => `m${c.milestone}=${c.value}`).join(', ')}`);
    expect(s.pot.map((c) => [c.milestone, c.value])).toEqual([
      [0, 30n * U],
      [1, 20n * U],
      [2, 10n * U],
    ]);
    expect(s.totalRaised).toBe(60n * U);
    await call(admin, campaign1, 'finalizeFunding', []);
    s = mapLedgerToState(await readLedger(campaign1), { address: campaign1, network: admin.s.config.networkId, observedAtBlock: null });
    expect(s.status).toBe('FUNDED');
  });

  it('9. organizer submits evidence hash for milestone 0', async () => {
    const hash = createHash('sha256').update('openpalm devnet evidence').digest();
    await call(admin, campaign1, 'submitMilestoneEvidence', [0n, new Uint8Array(hash)], { organizerSecretKey: sk.org });
    const l = await readLedger(campaign1);
    expect(toHex(l.evidenceHash.lookup(0n))).toBe(hash.toString('hex'));
    expect(l.status).toBe(CampaignStatus.IN_PROGRESS);
  });

  it('10-11. reviewer 1 approves → still locked; beneficiary claim is rejected', async () => {
    await call(admin, campaign1, 'approveMilestone', [0n], { reviewerSecretKey: sk.r[0]! });
    expect((await readLedger(campaign1)).milestoneStatus.lookup(0n)).toBe(MilestoneStatus.EVIDENCE_SUBMITTED);
    await expect(
      call(ben, campaign1, 'claimMilestoneCoin', [contributions[0]!.nonce], { beneficiarySecretKey: sk.ben[0]! }),
    ).rejects.toThrow(/not been approved/);
  });

  it('12. reviewer 2 approves → claimable', async () => {
    await call(admin, campaign1, 'approveMilestone', [0n], { reviewerSecretKey: sk.r[1]! });
    expect((await readLedger(campaign1)).milestoneStatus.lookup(0n)).toBe(MilestoneStatus.APPROVED);
  });

  it('13-14. beneficiary claims from its own wallet and receives the coin', async () => {
    const before = await balance(ben);
    await call(ben, campaign1, 'claimMilestoneCoin', [contributions[0]!.nonce], { beneficiarySecretKey: sk.ben[0]! });
    expect(await waitBalance(ben, (b) => b === before + 30n * U)).toBe(before + 30n * U);
    const l = await readLedger(campaign1);
    expect(l.milestoneStatus.lookup(0n)).toBe(MilestoneStatus.RELEASED);
    expect(l.releasedTotal).toBe(30n * U);
    expect(l.spentCoins.lookup(contributions[0]!.nonce)).toBe(true);
  });

  let campaign2: string;
  let refundable: (typeof contributions)[number];

  it('15-16. a second campaign with a short deadline gets one contribution and misses its target', async () => {
    const now = await latestBlockTimeSecs();
    const deadline = now + 90;
    campaign2 = (await deployCampaign([500n * U, 300n * U, 200n * U], deadline)).address;
    await contribute(A, 'A', campaign2, 0, 15n * U);
    refundable = contributions[contributions.length - 1]!;
    await expect(call(admin, campaign2, 'finalizeFunding', [])).rejects.toThrow(/still open/);
    while ((await latestBlockTimeSecs()) <= deadline) await new Promise((r) => setTimeout(r, 5000));
  });

  it('17. finalize after the deadline → FAILED_REFUNDABLE', async () => {
    await call(admin, campaign2, 'finalizeFunding', []);
    expect((await readLedger(campaign2)).status).toBe(CampaignStatus.FAILED_REFUNDABLE);
  });

  it('18-19. A refunds with its refund secret and gets the coin back', async () => {
    const before = await balance(A);
    await call(A, campaign2, 'refundContribution', [refundable.nonce], {
      refundSecrets: { [toHex(refundable.nonce)]: refundable.secret },
    });
    expect(await waitBalance(A, (b) => b === before + 15n * U)).toBe(before + 15n * U);
    expect((await readLedger(campaign2)).refundedTotal).toBe(15n * U);
  });

  it('20. a second refund of the same coin is rejected', async () => {
    await expect(
      call(A, campaign2, 'refundContribution', [refundable.nonce], {
        refundSecrets: { [toHex(refundable.nonce)]: refundable.secret },
      }),
    ).rejects.toThrow(/No such contribution/);
  });
});
