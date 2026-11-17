// Registers one campaign on the shared OpenPalmRegistry from a terms JSON.
//   OPENPALM_ADMIN_SECRET=<hex> npx tsx scripts/deploy/register-campaign.ts --registry <address> --terms ./terms.json
// terms.json (bigints as decimal strings, hex without 0x):
//   { campaignId, metadataCommitment, fundingColor, priceNumerator, priceDenominator,
//     targetFunding, maxAllocation, minPledge, maxPledge, selfServeThreshold,
//     deadline (unix seconds), organizerKey, adminKey, reviewerKeys: [3],
//     requirePublicationApproval?: boolean (default true), feeBps?: number (default 0, max 500) }
// Keys are role-key COMMITMENTS (registryRoleKey), never secrets.
import { readFileSync } from 'node:fs';
import { submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import type { FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';
import { fromHex, isHex, normalizeHex } from '../../src/lib/midnight/encoding';
import { openNodeSession } from '../../src/lib/midnight/node/session';
import {
  MAX_FEE_BPS,
  NodeCompiledRegistry,
  REGISTRY_PRIVATE_STATE_ID,
  REGISTRY_ZK_DIR,
  allocationColorFor,
  createRegistryPrivateState,
} from '../../src/lib/midnight/server/registry-contract';
import { arg, main, txSummary } from './common';

export interface RegisterTerms {
  campaignId: string;
  metadataCommitment: string;
  fundingColor: string;
  priceNumerator: bigint;
  priceDenominator: bigint;
  targetFunding: bigint;
  maxAllocation: bigint;
  minPledge: bigint;
  maxPledge: bigint;
  selfServeThreshold: bigint;
  deadline: bigint;
  organizerKey: string;
  adminKey: string;
  reviewerKeys: [string, string, string];
  requirePublicationApproval: boolean;
  feeBps: bigint;
}

const big = (v: unknown, name: string): bigint => {
  if ((typeof v === 'string' && /^\d+$/.test(v)) || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0)) return BigInt(v);
  throw new Error(`${name} must be a non-negative integer (decimal string)`);
};
const hex32 = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !isHex(v, 32)) throw new Error(`${name} must be 32 bytes of hex`);
  return normalizeHex(v);
};

/** Parses and pre-validates terms with the same rules the contract asserts. */
export function parseRegisterTerms(j: Record<string, unknown>, nowSecs = Math.floor(Date.now() / 1000)): RegisterTerms {
  const r = j.reviewerKeys;
  if (!Array.isArray(r) || r.length !== 3) throw new Error('reviewerKeys must have 3 entries');
  const t: RegisterTerms = {
    campaignId: hex32(j.campaignId, 'campaignId'),
    metadataCommitment: hex32(j.metadataCommitment, 'metadataCommitment'),
    fundingColor: hex32(j.fundingColor, 'fundingColor'),
    priceNumerator: big(j.priceNumerator, 'priceNumerator'),
    priceDenominator: big(j.priceDenominator, 'priceDenominator'),
    targetFunding: big(j.targetFunding, 'targetFunding'),
    maxAllocation: big(j.maxAllocation, 'maxAllocation'),
    minPledge: big(j.minPledge, 'minPledge'),
    maxPledge: big(j.maxPledge, 'maxPledge'),
    selfServeThreshold: big(j.selfServeThreshold, 'selfServeThreshold'),
    deadline: big(j.deadline, 'deadline'),
    organizerKey: hex32(j.organizerKey, 'organizerKey'),
    adminKey: hex32(j.adminKey, 'adminKey'),
    reviewerKeys: [hex32(r[0], 'reviewerKeys[0]'), hex32(r[1], 'reviewerKeys[1]'), hex32(r[2], 'reviewerKeys[2]')],
    requirePublicationApproval: j.requirePublicationApproval === undefined ? true : j.requirePublicationApproval === true,
    feeBps: j.feeBps === undefined ? 0n : big(j.feeBps, 'feeBps'),
  };
  if (t.priceNumerator === 0n || t.priceDenominator === 0n) throw new Error('The price must be positive');
  if (t.targetFunding === 0n) throw new Error('The funding target must be positive');
  if (t.maxAllocation === 0n) throw new Error('The maximum allocation must be positive');
  if (t.maxAllocation * t.priceNumerator < t.targetFunding * t.priceDenominator) throw new Error('maxAllocation at the price cannot reach the target');
  if (t.minPledge > t.maxPledge) throw new Error('minPledge exceeds maxPledge');
  if (t.deadline <= BigInt(nowSecs)) throw new Error('The deadline must be in the future');
  if (new Set(t.reviewerKeys).size !== 3) throw new Error('Reviewers must be three distinct identities');
  if (t.feeBps > MAX_FEE_BPS) throw new Error('The settlement fee cannot exceed 500 basis points');
  return t;
}

export const registerArgs = (t: RegisterTerms) => [
  fromHex(t.campaignId), fromHex(t.metadataCommitment), fromHex(t.fundingColor),
  t.priceNumerator, t.priceDenominator, t.targetFunding, t.maxAllocation, t.minPledge, t.maxPledge,
  t.selfServeThreshold, t.deadline, fromHex(t.organizerKey), fromHex(t.adminKey),
  t.reviewerKeys.map(fromHex), t.requirePublicationApproval, t.feeBps,
];

void main(async () => {
  const registry = normalizeHex(arg('registry') ?? process.env.OPENPALM_REGISTRY_ADDRESS ?? '');
  if (!isHex(registry, 32)) throw new Error('Pass --registry <address> or set OPENPALM_REGISTRY_ADDRESS.');
  const file = arg('terms');
  if (!file) throw new Error('Pass --terms <file.json>.');
  const terms = parseRegisterTerms(JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>);
  const secret = process.env.OPENPALM_ADMIN_SECRET?.trim() ?? '';
  if (!isHex(secret, 32)) throw new Error('Set OPENPALM_ADMIN_SECRET (the platform admin secret used at deploy).');

  const s = await openNodeSession();
  try {
    const providers = s.providers(REGISTRY_ZK_DIR);
    providers.privateStateProvider.setContractAddress(registry);
    await providers.privateStateProvider.set(REGISTRY_PRIVATE_STATE_ID, createRegistryPrivateState({ adminSecretKey: fromHex(secret) }));
    const out = await submitCallTx(providers, {
      compiledContract: NodeCompiledRegistry,
      contractAddress: registry,
      privateStateId: REGISTRY_PRIVATE_STATE_ID,
      circuitId: 'registerCampaign',
      args: registerArgs(terms),
    } as never);
    const pub = (out as { public: FinalizedTxData }).public;
    console.log(
      JSON.stringify(
        {
          network: s.config.networkId,
          registry,
          campaignId: terms.campaignId,
          allocationColor: allocationColorFor(registry, terms.campaignId),
          feeBps: terms.feeBps.toString(),
          ...txSummary(pub),
        },
        null,
        2,
      ),
    );
  } finally {
    await s.stop();
  }
});
