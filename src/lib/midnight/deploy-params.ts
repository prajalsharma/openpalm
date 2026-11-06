// Validation / parsing of DeployCampaignParams (shared by the browser adapter
// and scripts/deploy/deploy-campaign.ts). Mirrors the constructor's asserts so
// the user gets the message before paying for a proof.
import type { DeployCampaignParams } from '@/lib/chain/types';
import { fromHex, isHex, normalizeHex } from './encoding';

export function validateDeployParams(p: DeployCampaignParams, nowSecs = Math.floor(Date.now() / 1000)): string | null {
  const keys = [p.campaignId, p.metadataCommitment, p.tokenColor, p.organizerKey, p.adminKey, ...p.reviewerKeys, ...p.beneficiaryKeys];
  if (p.reviewerKeys.length !== 3 || p.beneficiaryKeys.length !== 3 || p.allocations.length !== 3) {
    return 'Exactly three reviewers, beneficiaries and allocations are required.';
  }
  if (!keys.every((k) => typeof k === 'string' && isHex(k, 32))) return 'Every id and key must be 32 bytes of hex.';
  if (p.allocations.some((a) => a <= 0n)) return 'Every milestone needs a non-zero allocation';
  if (p.allocations[0] + p.allocations[1] + p.allocations[2] !== p.fundingTarget) {
    return 'Milestone allocations must add up to the target';
  }
  if (new Set(p.reviewerKeys.map(normalizeHex)).size !== 3) return 'Reviewers must be three distinct identities';
  if (!Number.isSafeInteger(p.deadline) || p.deadline <= nowSecs) return 'The deadline must be in the future.';
  if (!Number.isSafeInteger(p.reviewDeadline) || p.reviewDeadline <= p.deadline) {
    return 'The review deadline must be after the funding deadline';
  }
  return null;
}

const big = (v: unknown, name: string): bigint => {
  if (typeof v === 'bigint') return v;
  if ((typeof v === 'string' && /^\d+$/.test(v)) || (typeof v === 'number' && Number.isSafeInteger(v))) return BigInt(v);
  throw new Error(`${name} must be a non-negative integer (decimal string)`);
};

/** Parses the JSON from GET /api/campaigns/[id]/deploy-params (bigints as strings). */
export function parseDeployParams(json: unknown): DeployCampaignParams {
  const j = json as Record<string, unknown>;
  const hex = (v: unknown, name: string) => {
    if (typeof v !== 'string' || !isHex(v, 32)) throw new Error(`${name} must be 32 bytes of hex`);
    return normalizeHex(v);
  };
  const three = <T,>(v: unknown, name: string, f: (x: unknown, n: string) => T): [T, T, T] => {
    if (!Array.isArray(v) || v.length !== 3) throw new Error(`${name} must have 3 entries`);
    return [f(v[0], `${name}[0]`), f(v[1], `${name}[1]`), f(v[2], `${name}[2]`)];
  };
  const deadline = Number(j.deadline);
  const reviewDeadline = Number(j.reviewDeadline);
  return {
    campaignId: hex(j.campaignId, 'campaignId'),
    metadataCommitment: hex(j.metadataCommitment, 'metadataCommitment'),
    tokenColor: hex(j.tokenColor, 'tokenColor'),
    fundingTarget: big(j.fundingTarget, 'fundingTarget'),
    deadline,
    reviewDeadline,
    allocations: three(j.allocations, 'allocations', big),
    organizerKey: hex(j.organizerKey, 'organizerKey'),
    adminKey: hex(j.adminKey, 'adminKey'),
    reviewerKeys: three(j.reviewerKeys, 'reviewerKeys', hex),
    beneficiaryKeys: three(j.beneficiaryKeys, 'beneficiaryKeys', hex),
  };
}

/** Constructor arguments for CampaignEscrow, in declaration order. */
export function constructorArgs(p: DeployCampaignParams): unknown[] {
  return [
    fromHex(p.campaignId),
    fromHex(p.metadataCommitment),
    fromHex(p.tokenColor),
    p.fundingTarget,
    BigInt(p.deadline),
    BigInt(p.reviewDeadline),
    [...p.allocations],
    fromHex(p.organizerKey),
    fromHex(p.adminKey),
    p.reviewerKeys.map(fromHex),
    p.beneficiaryKeys.map(fromHex),
  ];
}
