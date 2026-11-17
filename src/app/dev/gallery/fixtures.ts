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
    title: 'Dialysis access surgery for Amara Okafor',
    category: 'medical',
    summary: 'Amara, 34, needs a fistula operation and three months of dialysis while she waits for a transplant. Funds go straight to the hospital and the dialysis unit.',
    organizerName: 'Lagos Kidney Support Network',
    problemStatement: 'Amara has end-stage kidney disease. Without permanent dialysis access she relies on an emergency catheter that has already failed twice.',
    description: 'The surgery is booked at St. Nicholas Hospital for early December. Her family has covered the first consultation and scans.\n\nThe remaining costs are the operation itself, the first twelve weeks of dialysis, and post-operative medication. Every payment goes to the provider, not to the family.',
    budget: [
      { item: 'Fistula surgery (St. Nicholas Hospital)', amount: (5_400n * U).toString(), note: 'Quote dated 28 Oct' },
      { item: 'Dialysis, 36 sessions', amount: (5_760n * U).toString() },
      { item: 'Post-operative medication', amount: (840n * U).toString() },
    ],
    faq: [{ question: 'Why milestones?', answer: 'So the hospital is paid for surgery only once the operation report is reviewed, and dialysis only once sessions are invoiced.' }],
  }),
  campaign(2, { title: 'Clean water points for Kakuma Block 4', category: 'humanitarian', organizerName: 'Turkana Water Collective', organizerVerification: 'verified', summary: 'Three solar pumps and storage tanks serving 2,300 residents who now walk over an hour for water.', coverImageUrl: 'https://picsum.photos/seed/openpalm-water/1200/800' }),
  campaign(3, { title: 'Rebuild the Riverside community kitchen after the flood', category: 'community', organizerName: 'Riverside Neighbours', organizerVerification: 'pending', summary: 'The kitchen served 400 hot meals a week until October floods destroyed its equipment. We are replacing ovens, fridges and flooring.', coverImageUrl: 'https://picsum.photos/seed/openpalm-kitchen/1200/800' }),
  campaign(4, { title: 'Emergency shelter kits after the Valparaíso fires', category: 'emergency', organizerName: 'Cerro Alegre Relief', summary: 'Tents, bedding and cooking sets for 120 families who lost their homes.', coverImageUrl: null }),
];

export const milestones: Milestone[] = [
  { id: 'm0', campaignId: 'c1', position: 0, title: 'Surgery', description: 'Pays St. Nicholas Hospital for the fistula operation and two nights of inpatient care.', allocatedAmount: (5_400n * U).toString(), beneficiaryLabel: 'St. Nicholas Hospital billing', beneficiaryProfileId: 'b1', beneficiaryKey: hex('b1'), evidenceRequirements: ['Itemized hospital invoice', 'Signed operation report'] },
  { id: 'm1', campaignId: 'c1', position: 1, title: 'Dialysis, first twelve weeks', description: 'Covers 36 sessions at the Lekki dialysis unit, invoiced monthly.', allocatedAmount: (5_760n * U).toString(), beneficiaryLabel: 'Lekki Renal Centre', beneficiaryProfileId: 'b2', beneficiaryKey: hex('b2'), evidenceRequirements: ['Monthly session invoices', 'Attendance record signed by the unit'] },
  { id: 'm2', campaignId: 'c1', position: 2, title: 'Recovery medication', description: 'Antibiotics, anticoagulants and follow-up consultation.', allocatedAmount: (840n * U).toString(), beneficiaryLabel: 'MedPlus Pharmacy, Ikoyi', beneficiaryProfileId: 'b3', beneficiaryKey: hex('b3'), evidenceRequirements: ['Pharmacy receipt'] },
];

export const reviewers: ReviewerAssignment[] = [
  { id: 'r0', campaignId: 'c1', slot: 0, reviewerProfileId: 'rv0', reviewerName: 'Dr. Ifeoma Nwosu', reviewerCommitment: hex('rv0'), status: 'key_registered' },
  { id: 'r1', campaignId: 'c1', slot: 1, reviewerProfileId: 'rv1', reviewerName: 'Tunde Bakare', reviewerCommitment: hex('rv1'), status: 'key_registered' },
  { id: 'r2', campaignId: 'c1', slot: 2, reviewerProfileId: 'rv2', reviewerName: 'Grace Mensah', reviewerCommitment: hex('rv2'), status: 'key_registered' },
];

export const evidence: EvidenceRecord[] = [
  { id: 'e1', campaignId: 'c1', milestoneId: 'm0', position: 0, fileName: 'st-nicholas-invoice-0412.pdf', mimeType: 'application/pdf', sizeBytes: 412_330, sha256: hex('ev1'), uploadedBy: 'o1', submissionStatus: 'committed_on_chain', commitTxHash: hex('tx3'), createdAt: new Date(FIXTURE_NOW - 86400_000 * 2).toISOString() },
  { id: 'e2', campaignId: 'c1', milestoneId: 'm0', position: 0, fileName: 'operation-report-signed.jpg', mimeType: 'image/jpeg', sizeBytes: 1_830_000, sha256: hex('ev2'), uploadedBy: 'o1', submissionStatus: 'uploaded', commitTxHash: null, createdAt: new Date(FIXTURE_NOW - 86400_000 * 1).toISOString() },
];

export const transactions: ChainTransaction[] = [
  { id: 't1', campaignId: 'c1', milestonePosition: null, txHash: hex('tx1'), circuitName: 'deploy', operation: 'deploy', confirmationStatus: 'finalized', blockHeight: 184_220, createdAt: new Date(FIXTURE_NOW - 86400_000 * 12).toISOString() },
  { id: 't2', campaignId: 'c1', milestonePosition: 1, txHash: hex('tx2'), circuitName: 'submitContribution', operation: 'contribute', confirmationStatus: 'finalized', blockHeight: 186_901, createdAt: new Date(FIXTURE_NOW - 86400_000 * 6).toISOString() },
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
      { index: 0, allocation: 5_400n * U, raised: 3_100n * U, status: 'LOCKED', openCoins: 21, evidenceHash: null, evidenceRound: 0, approvals: 0, rejections: 0, beneficiaryKey: hex('b1') },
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
  [campaigns[3]!.contractAddress!]: state(4, { totalRaised: 12_000n * U, status: 'FUNDED', contributionCount: 341 }),
};

export function bundle(mode: 'funding' | 'review'): { bundle: CampaignBundle; state: CampaignOnChainState } {
  const s = mode === 'funding' ? fundingState : reviewState;
  return {
    bundle: { campaign: campaigns[0]!, milestones, reviewers, evidence: mode === 'funding' ? [] : evidence, transactions: mode === 'funding' ? transactions.slice(0, 2) : transactions },
    state: s,
  };
}
