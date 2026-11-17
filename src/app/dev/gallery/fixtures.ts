// DEV GALLERY ONLY. Sample props for /dev/gallery (notFound() in production). Never imported elsewhere.
import type { Campaign, ChainTransaction, EvidenceRecord, Milestone, ReviewerAssignment } from '@/types/domain';
import type { CampaignBundle } from '@/types/repository';
import type { CampaignOnChainState } from '@/lib/chain/types';

// Hour-rounded so server and client render the same fixture times (no hydration drift).
const FIXTURE_NOW = Math.floor(Date.now() / 3_600_000) * 3_600_000;

const U = 1_000_000n;
const hex = (seed: string) => Array.from({ length: 64 }, (_, i) => ((seed.charCodeAt(i % seed.length) * (i + 7)) % 16).toString(16)).join('');

function campaign(i: number, p: Partial<Campaign>): Campaign {
  return {
    id: `c${i}`,
    slug: `sample-${i}`,
    title: 'Sample campaign',
    category: 'medical',
    summary: '',
    description: '',
    problemStatement: '',
    coverImageUrl: `https://picsum.photos/seed/openpalm-${i}/1200/800`,
    organizerId: `o${i}`,
    organizerName: 'Sample organizer',
    organizerVerification: 'verified',
    targetAmount: (12_000n * U).toString(),
    tokenColor: null,
    deadline: new Date(FIXTURE_NOW + 1000 * 86400 * (9 + i * 5)).toISOString(),
    chainCampaignId: hex(`cid${i}`),
    contractAddress: hex(`addr${i}`),
    metadataHash: hex(`meta${i}`),
    appStatus: 'live',
    network: 'preprod',
    budget: [],
    faq: [],
    createdAt: new Date(FIXTURE_NOW - 86400_000 * i).toISOString(),
    ...p,
  };
}

export const campaigns: Campaign[] = [
  campaign(1, {
    slug: 'trishuli-footbridge',
    title: 'Footbridge for Trishuli ward 4 after the August floods',
    category: 'emergency',
    summary: 'The August 2026 floods took the only footbridge on the Trishuli corridor. A steel suspension bridge reconnects 640 households to the school and the health post.',
    organizerName: 'Trishuli Ward 4 Reconstruction Committee',
    problemStatement: 'Since the floods, children cross the river by a rope line or walk two hours around. The health post is on the far bank.',
    description: 'Test-network demonstration. Names and figures illustrate the flow and are not a real appeal.\n\nA local fabricator has quoted for a 48 m steel suspension bridge. The ward committee has the anchorage land and volunteer labour.',
    budget: [
      { item: 'Steel cables, deck and towers', amount: (7_200n * U).toString(), note: 'Fabricator quote' },
      { item: 'Anchorage concrete and gabions', amount: (3_100n * U).toString() },
      { item: 'Engineer sign-off and load test', amount: (1_700n * U).toString() },
    ],
    faq: [{ question: 'Why three milestones?', answer: 'Reviewers check each stage in public: materials delivered, anchorages built, bridge load-tested.' }],
    coverImageUrl: null,
  }),
  campaign(2, {
    slug: 'haa-flood-shelter',
    title: 'Flood shelter and supplies for Haa valley families',
    category: 'humanitarian',
    organizerName: 'Haa Dzongkhag Volunteers',
    summary: 'October 2025 flash floods in Haa, Bhutan left 85 families without dry shelter. Insulated tents and winter supplies until rebuilding.',
    coverImageUrl: null,
  }),
  campaign(3, {
    slug: 'aceh-clean-water',
    title: 'Clean water points in Aceh and North Sumatra',
    category: 'community',
    organizerName: 'Aceh Water Relief Network',
    organizerVerification: 'pending',
    summary: 'After the Sumatra floods of late 2025, wells are contaminated. Six filtered water points for villages in Aceh and North Sumatra, Indonesia.',
    coverImageUrl: null,
  }),
];

export const milestones: Milestone[] = [
  { id: 'm0', campaignId: 'c1', position: 0, title: 'Materials delivered', description: 'Cables, deck panels and towers delivered to the east bank.', allocatedAmount: (7_200n * U).toString(), beneficiaryLabel: 'Trishuli Steel Works', beneficiaryProfileId: 'b1', beneficiaryKey: hex('b1'), evidenceRequirements: ['Supplier invoice', 'Delivery photos with date'] },
  { id: 'm1', campaignId: 'c1', position: 1, title: 'Anchorages built', description: 'Both anchorages poured and cured, gabion walls in place.', allocatedAmount: (3_100n * U).toString(), beneficiaryLabel: 'Ward 4 construction account', beneficiaryProfileId: 'b2', beneficiaryKey: hex('b2'), evidenceRequirements: ['Concrete receipts', 'Site engineer note'] },
  { id: 'm2', campaignId: 'c1', position: 2, title: 'Load test and opening', description: 'Independent load test and sign-off before the bridge opens.', allocatedAmount: (1_700n * U).toString(), beneficiaryLabel: 'Licensed structural engineer', beneficiaryProfileId: 'b3', beneficiaryKey: hex('b3'), evidenceRequirements: ['Signed load-test report'] },
];

export const reviewers: ReviewerAssignment[] = [
  { id: 'r0', campaignId: 'c1', slot: 0, reviewerProfileId: 'rv0', reviewerName: 'Sita Gurung, district engineer', reviewerCommitment: hex('rv0'), status: 'key_registered' },
  { id: 'r1', campaignId: 'c1', slot: 1, reviewerProfileId: 'rv1', reviewerName: 'Bikash Shrestha, journalist', reviewerCommitment: hex('rv1'), status: 'key_registered' },
  { id: 'r2', campaignId: 'c1', slot: 2, reviewerProfileId: 'rv2', reviewerName: 'Anita Rai, ward health officer', reviewerCommitment: hex('rv2'), status: 'key_registered' },
];

export const evidence: EvidenceRecord[] = [
  { id: 'e1', campaignId: 'c1', milestoneId: 'm0', position: 0, fileName: 'steel-works-invoice-0812.pdf', mimeType: 'application/pdf', sizeBytes: 412_330, sha256: hex('ev1'), uploadedBy: 'o1', submissionStatus: 'committed_on_chain', commitTxHash: hex('tx3'), createdAt: new Date(FIXTURE_NOW - 86400_000 * 2).toISOString() },
  { id: 'e2', campaignId: 'c1', milestoneId: 'm0', position: 0, fileName: 'delivery-east-bank.jpg', mimeType: 'image/jpeg', sizeBytes: 1_830_000, sha256: hex('ev2'), uploadedBy: 'o1', submissionStatus: 'uploaded', commitTxHash: null, createdAt: new Date(FIXTURE_NOW - 86400_000 * 1).toISOString() },
];

export const transactions: ChainTransaction[] = [
  { id: 't1', campaignId: 'c1', milestonePosition: null, txHash: hex('tx1'), circuitName: 'deploy', operation: 'deploy', confirmationStatus: 'finalized', blockHeight: 184_220, createdAt: new Date(FIXTURE_NOW - 86400_000 * 12).toISOString() },
  { id: 't3', campaignId: 'c1', milestonePosition: 0, txHash: hex('tx3'), circuitName: 'submitMilestoneEvidence', operation: 'evidence', confirmationStatus: 'finalized', blockHeight: 190_114, createdAt: new Date(FIXTURE_NOW - 86400_000 * 2).toISOString() },
  { id: 't4', campaignId: 'c1', milestonePosition: 0, txHash: hex('tx4'), circuitName: 'approveMilestone', operation: 'approve', confirmationStatus: 'pending', blockHeight: null, createdAt: new Date(FIXTURE_NOW - 3600_000).toISOString() },
];

function state(i: number, p: Partial<CampaignOnChainState>): CampaignOnChainState {
  const c = campaigns[i - 1]!;
  return {
    address: c.contractAddress!,
    network: 'preprod',
    campaignId: c.chainCampaignId,
    metadataCommitment: c.metadataHash!,
    tokenColor: hex('tusd'),
    fundingTarget: 12_000n * U,
    deadline: Math.floor(new Date(c.deadline).getTime() / 1000),
    reviewDeadline: Math.floor(new Date(c.deadline).getTime() / 1000) + 180 * 86400,
    organizerKey: hex('org'),
    adminKey: hex('adm'),
    reviewerKeys: [hex('rv0'), hex('rv1'), hex('rv2')],
    status: 'FUNDING',
    totalRaised: 4_310n * U,
    releasedTotal: 0n,
    refundedTotal: 0n,
    contributionCount: 37,
    milestones: [
      { index: 0, allocation: 7_200n * U, raised: 3_100n * U, status: 'LOCKED', openCoins: 21, evidenceHash: null, evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: hex('b1') },
      { index: 1, allocation: 5_760n * U, raised: 1_210n * U, status: 'LOCKED', openCoins: 16, evidenceHash: null, evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: hex('b2') },
      { index: 2, allocation: 840n * U, raised: 0n, status: 'LOCKED', openCoins: 0, evidenceHash: null, evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: hex('b3') },
    ],
    votes: [],
    pot: [
      { nonce: hex('n1'), value: 250n * U, milestone: 0, mtIndex: 12n },
      { nonce: hex('n2'), value: 40n * U + 500_000n, milestone: 1, mtIndex: 13n },
      { nonce: hex('n3'), value: 1_000n * U, milestone: 0, mtIndex: 14n },
    ],
    spent: [],
    observedAtBlock: 190_412,
    ...p,
  };
}

/** Campaign 1 mid-review: funded, milestone 1 in review with one approval. */
export const reviewState = state(1, {
  status: 'IN_PROGRESS',
  totalRaised: 12_000n * U,
  contributionCount: 112,
  milestones: [
    { index: 0, allocation: 5_400n * U, raised: 5_400n * U, status: 'EVIDENCE_SUBMITTED', openCoins: 48, evidenceHash: hex('ev1'), evidenceRound: 1, approvals: 1, rejections: 0, beneficiaryKey: hex('b1') },
    { index: 1, allocation: 5_760n * U, raised: 5_760n * U, status: 'LOCKED', openCoins: 51, evidenceHash: null, evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: hex('b2') },
    { index: 2, allocation: 840n * U, raised: 840n * U, status: 'LOCKED', openCoins: 13, evidenceHash: null, evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: hex('b3') },
  ],
  votes: [{ milestone: 0, round: 1, slot: 0, approve: true }],
});

export const fundingState = state(1, {});

export const chainStates: Record<string, CampaignOnChainState> = {
  [campaigns[1]!.contractAddress!]: state(2, { totalRaised: 9_870n * U, contributionCount: 204 }),
  [campaigns[2]!.contractAddress!]: state(3, { totalRaised: 1_150n * U, contributionCount: 19 }),
};

export function bundle(mode: 'funding' | 'review'): { bundle: CampaignBundle; state: CampaignOnChainState } {
  const s = mode === 'funding' ? fundingState : reviewState;
  return {
    bundle: { campaign: campaigns[0]!, milestones, reviewers, evidence: mode === 'funding' ? [] : evidence, transactions: mode === 'funding' ? transactions.slice(0, 1) : transactions },
    state: s,
  };
}
