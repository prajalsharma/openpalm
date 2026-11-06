import { describe, expect, it } from 'vitest';
import type { CampaignOnChainState, DeployCampaignParams } from '@/lib/chain/types';
import { toCampaign, toChainTransaction, toEvidenceRecord, toReviewerAssignment, rowsToDraft } from '@/lib/database/mappers';
import type { CampaignRow, MilestoneRow } from '@/lib/database/rows';
import { buildDeployParams, keyStatus, validateReviewerSelection, type ReviewerKeyRow } from '@/server/campaigns';
import { compareDeployment, serializeState } from '@/server/chain';
import { RateLimiter } from '@/server/rate-limit';
import {
  campaignDraftPatchSchema,
  campaignDraftSchema,
  hex32,
  listQuerySchema,
  registerKeySchema,
  reportTransactionSchema,
  reviewDecisionSchema,
  sanitizeSearch,
  slugify,
} from '@/server/schemas';
import { MAX_EVIDENCE_BYTES, sanitizeFileName, sniffEvidenceMime } from '@/server/upload';

const future = new Date(Date.now() + 30 * 86400_000).toISOString();
export const validDraft = {
  title: 'Clinic roof repair',
  category: 'community',
  summary: 'Fix the roof before the rains.',
  description: 'Long form',
  problemStatement: 'It leaks',
  targetAmount: '300',
  deadline: future,
  budget: [{ item: 'Tiles', amount: '300' }],
  milestones: [0, 1, 2].map((p) => ({
    position: p,
    title: `Milestone ${p + 1}`,
    description: '',
    allocatedAmount: '100',
    evidenceRequirements: ['Invoice'],
    beneficiaryLabel: 'Supplier',
  })),
  faq: [],
  organizerName: 'Olga',
  organizerBio: '',
};

describe('campaign draft validation', () => {
  it('accepts a valid draft', () => {
    expect(campaignDraftSchema.safeParse(validDraft).success).toBe(true);
  });
  it('rejects allocations that do not sum to the target', () => {
    const r = campaignDraftSchema.safeParse({ ...validDraft, targetAmount: '301' });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toMatch(/add up/);
  });
  it('rejects zero allocations, wrong positions, past deadlines, http covers, huge amounts', () => {
    const ms = structuredClone(validDraft.milestones);
    ms[0]!.allocatedAmount = '0';
    expect(campaignDraftSchema.safeParse({ ...validDraft, milestones: ms }).success).toBe(false);
    const ms2 = structuredClone(validDraft.milestones);
    ms2[0]!.position = 1;
    expect(campaignDraftSchema.safeParse({ ...validDraft, milestones: ms2 }).success).toBe(false);
    expect(campaignDraftSchema.safeParse({ ...validDraft, deadline: new Date(Date.now() - 1000).toISOString() }).success).toBe(false);
    expect(campaignDraftSchema.safeParse({ ...validDraft, coverImageUrl: 'http://x.org/a.png' }).success).toBe(false);
    expect(campaignDraftSchema.safeParse({ ...validDraft, targetAmount: (1n << 128n).toString() }).success).toBe(false);
    expect(campaignDraftSchema.safeParse({ ...validDraft, targetAmount: '1e3' }).success).toBe(false);
    expect(campaignDraftSchema.safeParse({ ...validDraft, milestones: validDraft.milestones.slice(0, 2) }).success).toBe(false);
  });
  it('patch schema is strict and non-empty', () => {
    expect(campaignDraftPatchSchema.safeParse({}).success).toBe(false);
    expect(campaignDraftPatchSchema.safeParse({ title: 'Better title' }).success).toBe(true);
    expect(campaignDraftPatchSchema.safeParse({ appStatus: 'live' }).success).toBe(false);
    expect(campaignDraftPatchSchema.safeParse({ chainCampaignId: 'ab'.repeat(32) }).success).toBe(false);
  });
});

describe('other request schemas', () => {
  it('hex32 normalizes case and 0x, rejects wrong lengths', () => {
    expect(hex32.parse('0x' + 'AB'.repeat(32))).toBe('ab'.repeat(32));
    expect(hex32.safeParse('ab'.repeat(31)).success).toBe(false);
    expect(hex32.safeParse('zz'.repeat(32)).success).toBe(false);
  });
  it('review: approve needs 3 distinct reviewers; reject needs a note', () => {
    const a = '11111111-1111-4111-8111-111111111111';
    const b = '22222222-2222-4222-8222-222222222222';
    const c = '33333333-3333-4333-8333-333333333333';
    expect(reviewDecisionSchema.safeParse({ decision: 'approve', reviewerProfileIds: [a, b, c] }).success).toBe(true);
    expect(reviewDecisionSchema.safeParse({ decision: 'approve' }).success).toBe(false);
    expect(reviewDecisionSchema.safeParse({ decision: 'approve', reviewerProfileIds: [a, a, c] }).success).toBe(false);
    expect(reviewDecisionSchema.safeParse({ decision: 'approve', reviewerProfileIds: [a, b] }).success).toBe(false);
    expect(reviewDecisionSchema.safeParse({ decision: 'reject' }).success).toBe(false);
    expect(reviewDecisionSchema.safeParse({ decision: 'reject', note: 'Insufficient detail' }).success).toBe(true);
  });
  it('keys: slot required exactly for reviewer/beneficiary; never accepts secrets', () => {
    const k = 'ab'.repeat(32);
    expect(registerKeySchema.safeParse({ role: 'organizer', publicKey: k }).success).toBe(true);
    expect(registerKeySchema.safeParse({ role: 'organizer', slot: 0, publicKey: k }).success).toBe(false);
    expect(registerKeySchema.safeParse({ role: 'reviewer', publicKey: k }).success).toBe(false);
    expect(registerKeySchema.safeParse({ role: 'reviewer', slot: 2, publicKey: k }).success).toBe(true);
    expect(registerKeySchema.safeParse({ role: 'reviewer', slot: 3, publicKey: k }).success).toBe(false);
    expect(registerKeySchema.safeParse({ role: 'organizer', publicKey: k, secret: k }).success).toBe(false);
  });
  it('transactions: strict, known circuits only', () => {
    const base = { campaignId: '11111111-1111-4111-8111-111111111111', txHash: 'cd'.repeat(32), circuit: 'submitContribution' };
    expect(reportTransactionSchema.safeParse(base).success).toBe(true);
    expect(reportTransactionSchema.safeParse({ ...base, circuit: 'stealFunds' }).success).toBe(false);
    expect(reportTransactionSchema.safeParse({ ...base, refundSecret: 'x' }).success).toBe(false);
    expect(reportTransactionSchema.safeParse({ ...base, milestonePosition: 5 }).success).toBe(false);
  });
  it('list query: coerces numbers and caps limit', () => {
    expect(listQuerySchema.parse({ limit: '5', offset: '10' })).toMatchObject({ limit: 5, offset: 10 });
    expect(listQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    expect(listQuerySchema.safeParse({ sort: 'random' }).success).toBe(false);
  });
  it('search text is stripped of PostgREST filter syntax', () => {
    expect(sanitizeSearch('roof),id.eq.1')).toBe('roof id eq 1');
    expect(sanitizeSearch('%_*')).toBeNull();
    expect(sanitizeSearch('clinic roof')).toBe('clinic roof');
  });
  it('slugify', () => {
    expect(slugify('Clinic Roof — Phase 2!')).toBe('clinic-roof-phase-2');
    expect(slugify('Ünïcödé')).toBe('unicode');
    expect(slugify('!!')).toBe('campaign');
  });
});

describe('evidence upload checks', () => {
  const pad = (head: number[]) => new Uint8Array([...head, ...new Array(16).fill(0)]);
  it('detects allowed types by magic bytes', () => {
    expect(sniffEvidenceMime(pad([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe('application/pdf');
    expect(sniffEvidenceMime(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffEvidenceMime(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffEvidenceMime(pad([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
  });
  it('rejects html, svg, zip, RIFF-but-not-WEBP and empty', () => {
    expect(sniffEvidenceMime(new TextEncoder().encode('<html><script>'))).toBeNull();
    expect(sniffEvidenceMime(new TextEncoder().encode('<svg xmlns='))).toBeNull();
    expect(sniffEvidenceMime(pad([0x50, 0x4b, 0x03, 0x04]))).toBeNull();
    expect(sniffEvidenceMime(pad([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20]))).toBeNull();
    expect(sniffEvidenceMime(new Uint8Array())).toBeNull();
  });
  it('file names are sanitized and get the sniffed extension', () => {
    expect(sanitizeFileName('../../etc/passwd', 'application/pdf')).toBe('passwd.pdf');
    expect(sanitizeFileName('invoice.html', 'image/png')).toBe('invoice.png');
    expect(sanitizeFileName('a<b>c.pdf', 'application/pdf')).toBe('a_b_c.pdf');
    expect(MAX_EVIDENCE_BYTES).toBe(10 * 1024 * 1024);
  });
});

describe('rate limiter', () => {
  it('allows `limit` hits per window then reports seconds to wait', () => {
    const rl = new RateLimiter(3, 60_000);
    expect([0, 1, 2].map(() => rl.hit('k', 1000))).toEqual([0, 0, 0]);
    expect(rl.hit('k', 1000)).toBe(60);
    expect(rl.hit('other', 1000)).toBe(0);
    expect(rl.hit('k', 61_001)).toBe(0);
  });
});

// ───────── deployment verification ─────────
const K = (b: string) => b.repeat(32);
const campaignRow: CampaignRow = {
  id: 'c1', slug: 'roof-abc123', title: 'Clinic roof repair', category: 'community', summary: 's', description: 'd',
  problem_statement: 'p', cover_image_url: null, organizer_id: 'org', organizer_name: 'Olga', organizer_bio: '',
  organizer_verification: 'verified', target_amount: '300', token_color: null, deadline: '2027-01-01T00:00:00+00:00',
  review_deadline: null, chain_campaign_id: K('c0'), contract_address: null, deploy_tx_hash: null, metadata_hash: null, app_status: 'ready_to_deploy',
  network: 'preprod', budget: [], faq: [], organizer_key: K('01'), admin_key: K('02'), admin_profile_id: 'adm', featured: false,
  created_at: '2026-11-01T00:00:00Z',
};
const milestoneRows: MilestoneRow[] = [0, 1, 2].map((p) => ({
  id: `m${p}`, campaign_id: 'c1', position: p, title: `M${p}`, description: '', allocated_amount: '100',
  beneficiary_label: 'S', beneficiary_profile_id: `b${p}`, beneficiary_key: K(`b${p}`), evidence_requirements: [],
}));
const reviewerRows: ReviewerKeyRow[] = [0, 1, 2].map((s) => ({ slot: s, reviewer_profile_id: `r${s}`, reviewer_commitment: K(`a${s}`), status: 'key_registered' }));

function stateFrom(p: DeployCampaignParams): CampaignOnChainState {
  return {
    address: K('dd'), network: 'preprod', campaignId: p.campaignId, metadataCommitment: p.metadataCommitment, tokenColor: p.tokenColor,
    fundingTarget: p.fundingTarget, deadline: p.deadline, reviewDeadline: p.reviewDeadline, organizerKey: p.organizerKey, adminKey: p.adminKey, reviewerKeys: p.reviewerKeys,
    status: 'FUNDING', totalRaised: 0n, releasedTotal: 0n, refundedTotal: 0n, contributionCount: 0,
    milestones: [0, 1, 2].map((i) => ({
      index: i as 0 | 1 | 2, allocation: p.allocations[i]!, raised: 0n, status: 'LOCKED', openCoins: 0, evidenceHash: null,
      evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: p.beneficiaryKeys[i]!,
    })) as CampaignOnChainState['milestones'],
    votes: [], pot: [{ nonce: K('ff'), value: 5n, milestone: 0, mtIndex: 7n }], spent: [], observedAtBlock: 100,
  };
}

describe('deployment verification', () => {
  const chainCfg = { tokenColor: K('5c'), reviewDeadline: '2027-04-01T00:00:00Z' };
  const params = buildDeployParams(campaignRow, milestoneRows, reviewerRows, chainCfg);

  it('builds constructor params from rows (8 keys, allocations, unix deadline)', () => {
    expect(params.allocations).toEqual([100n, 100n, 100n]);
    expect(params.fundingTarget).toBe(300n);
    expect(params.deadline).toBe(1798761600);
    expect(params.reviewerKeys).toEqual([K('a0'), K('a1'), K('a2')]);
    expect(params.beneficiaryKeys).toEqual([K('b0'), K('b1'), K('b2')]);
    expect(params.metadataCommitment).toMatch(/^[0-9a-f]{64}$/);
    expect(params.tokenColor).toBe(K('5c'));
    expect(params.reviewDeadline).toBe(1806537600);
  });

  it('refuses to build params while keys are missing', () => {
    const rv = reviewerRows.map((r, i) => (i === 1 ? { ...r, reviewer_commitment: null } : r));
    expect(keyStatus(campaignRow, milestoneRows, rv).missing).toEqual(['reviewer[1]']);
    expect(() => buildDeployParams({ ...campaignRow, admin_key: null }, milestoneRows, reviewerRows, chainCfg)).toThrow(/role key/);
    expect(() => buildDeployParams(campaignRow, milestoneRows, reviewerRows, { ...chainCfg, reviewDeadline: campaignRow.deadline })).toThrow(/review deadline/);
  });

  it('exact on-chain match → no mismatches', () => {
    expect(compareDeployment(params, stateFrom(params))).toEqual([]);
  });

  it('every committed parameter is checked', () => {
    const cases: [string, (s: CampaignOnChainState) => void][] = [
      ['campaignId', (s) => (s.campaignId = K('99'))],
      ['metadataCommitment', (s) => (s.metadataCommitment = K('99'))],
      ['tokenColor', (s) => (s.tokenColor = K('99'))],
      ['reviewDeadline', (s) => (s.reviewDeadline += 1)],
      ['fundingTarget', (s) => (s.fundingTarget = 301n)],
      ['deadline', (s) => (s.deadline += 1)],
      ['organizerKey', (s) => (s.organizerKey = K('99'))],
      ['adminKey', (s) => (s.adminKey = K('99'))],
      ['reviewerKeys[2]', (s) => (s.reviewerKeys = [s.reviewerKeys[0], s.reviewerKeys[1], K('99')])],
      ['allocations[1]', (s) => (s.milestones[1].allocation = 99n)],
      ['beneficiaryKeys[0]', (s) => (s.milestones[0].beneficiaryKey = K('99'))],
    ];
    for (const [field, mutate] of cases) {
      const s = stateFrom(params);
      mutate(s);
      expect(compareDeployment(params, s).map((m) => m.field), field).toEqual([field]);
    }
  });

  it('serializes on-chain bigints as strings', () => {
    const json = JSON.parse(JSON.stringify(serializeState(stateFrom(params))));
    expect(json.fundingTarget).toBe('300');
    expect(json.milestones[0].allocation).toBe('100');
    expect(json.pot[0]).toEqual({ nonce: K('ff'), value: '5', milestone: 0, mtIndex: '7' });
  });
});

describe('approval rule', () => {
  const profiles = [
    { id: 'r1', role: 'reviewer' },
    { id: 'r2', role: 'reviewer' },
    { id: 'r3', role: 'reviewer' },
    { id: 'c1', role: 'contributor' },
    { id: 'org', role: 'reviewer' },
  ];
  it('accepts 3 distinct reviewers', () => {
    expect(validateReviewerSelection(['r1', 'r2', 'r3'], 'org', profiles)).toBeNull();
  });
  it('rejects duplicates, the organizer, non-reviewers, unknown ids and beneficiaries', () => {
    expect(validateReviewerSelection(['r1', 'r1', 'r3'], 'org', profiles)).toMatch(/different/);
    expect(validateReviewerSelection(['r1', 'r2', 'org'], 'org', profiles)).toMatch(/organizer/);
    expect(validateReviewerSelection(['r1', 'r2', 'c1'], 'org', profiles)).toMatch(/reviewer role/);
    expect(validateReviewerSelection(['r1', 'r2', 'zz'], 'org', profiles)).toMatch(/does not exist/);
    expect(validateReviewerSelection(['r1', 'r2', 'r3'], 'org', profiles, ['r3'])).toMatch(/beneficiary/);
    expect(validateReviewerSelection(['r1', 'r2'], 'org', profiles)).toMatch(/three/);
  });
});

describe('mappers', () => {
  it('campaign row → domain', () => {
    const c = toCampaign(campaignRow);
    expect(c).toMatchObject({ id: 'c1', chainCampaignId: K('c0'), appStatus: 'ready_to_deploy', targetAmount: '300', organizerVerification: 'verified' });
    expect(c.deadline).toBe('2027-01-01T00:00:00.000Z');
    expect('organizer_key' in c).toBe(false);
  });
  it('rows → draft round-trip passes validation shape', () => {
    const d = rowsToDraft(campaignRow, milestoneRows);
    expect(d.milestones.map((m) => m.position)).toEqual([0, 1, 2]);
    expect(d.targetAmount).toBe('300');
  });
  it('transactions: block height from string; evidence; public reviewer without id', () => {
    expect(
      toChainTransaction({
        id: 't', campaign_id: 'c', milestone_position: null, tx_hash: K('aa'), circuit_name: 'deploy', operation: 'x',
        confirmation_status: 'finalized', block_height: '123', created_at: 'now',
      }).blockHeight,
    ).toBe(123);
    const e = toEvidenceRecord({
      id: 'e', campaign_id: 'c', milestone_id: 'm', position: 1, file_name: 'f.pdf', mime_type: 'application/pdf', size_bytes: 9,
      sha256: K('ab'), uploaded_by: 'u', submission_status: 'uploaded', commit_tx_hash: null, created_at: 'now', storage_path: 'c/x',
    });
    expect('storage_path' in e || 'storagePath' in e).toBe(false);
    expect(
      toReviewerAssignment({ id: 'r', campaign_id: 'c', slot: 0, reviewer_profile_id: null, reviewer_name: 'Rita', reviewer_commitment: null, status: 'invited' })
        .reviewerProfileId,
    ).toBe('');
  });
});
