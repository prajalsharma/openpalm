// FROZEN SHARED TYPES — owned by the lead (Agent 0).
// App/off-chain metadata shapes shared by backend, frontend and AI.
// On-chain state shapes live in src/lib/chain/types.ts.
// Amounts crossing JSON are decimal strings of base units (bigint-safe).

export type UserRole = 'contributor' | 'organizer' | 'reviewer' | 'admin';
export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type CampaignCategory = 'medical' | 'emergency' | 'community' | 'humanitarian';

/** Off-chain workflow status. On-chain status always comes from the chain. */
export type CampaignAppStatus =
  | 'draft'
  | 'submitted' // waiting for admin review
  | 'changes_requested'
  | 'approved' // admin approved; reviewers + beneficiaries registering keys
  | 'ready_to_deploy' // all 7 role keys registered
  | 'live' // escrow deployed (contract_address set)
  | 'rejected'
  | 'suspended'; // admin moderation flag; on-chain cancel is a separate tx

export type ConfirmationStatus = 'pending' | 'finalized' | 'failed';
export type EvidenceSubmissionStatus = 'uploaded' | 'committed_on_chain' | 'superseded';

export interface Profile {
  id: string;
  email: string | null;
  displayName: string;
  role: UserRole;
  verificationStatus: VerificationStatus;
  createdAt: string;
}

export interface BudgetLine {
  item: string;
  amount: string; // base units
  note?: string;
}

export interface MilestoneDraft {
  position: 0 | 1 | 2;
  title: string;
  description: string;
  allocatedAmount: string; // base units
  evidenceRequirements: string[];
  beneficiaryLabel: string; // human label, e.g. "Northside Clinic supplier"; the key is registered separately
}

export interface CampaignDraft {
  title: string;
  category: CampaignCategory;
  summary: string; // one paragraph
  description: string; // long form, markdown allowed
  problemStatement: string;
  targetAmount: string; // base units of tUSD
  deadline: string; // ISO
  budget: BudgetLine[];
  milestones: [MilestoneDraft, MilestoneDraft, MilestoneDraft];
  faq: { question: string; answer: string }[];
  coverImageUrl?: string;
  organizerName: string;
  organizerBio: string;
}

export interface Campaign {
  id: string;
  /** test-network demonstration, never a real appeal (set server-side only) */
  isDemo?: boolean;
  /** beneficiary details and evidence are reviewer/admin-only */
  sensitiveBeneficiary?: boolean;
  /** public sources for the facts in the description (https, max 10) */
  sourceUrls?: string[];
  slug: string;
  title: string;
  category: CampaignCategory;
  summary: string;
  description: string;
  problemStatement: string;
  coverImageUrl: string | null;
  organizerId: string;
  organizerName: string;
  organizerVerification: VerificationStatus;
  targetAmount: string;
  tokenColor: string | null;
  deadline: string;
  chainCampaignId: string; // 32-byte hex used as the contract's campaignId
  contractAddress: string | null;
  metadataHash: string | null; // sha256 hex of canonical metadata JSON, committed on chain
  appStatus: CampaignAppStatus;
  network: string;
  budget: BudgetLine[];
  faq: { question: string; answer: string }[];
  createdAt: string;
}

export interface Milestone {
  id: string;
  campaignId: string;
  position: 0 | 1 | 2;
  title: string;
  description: string;
  allocatedAmount: string;
  beneficiaryLabel: string;
  beneficiaryProfileId: string | null;
  beneficiaryKey: string | null; // roleKey commitment registered by the beneficiary
  evidenceRequirements: string[];
}

export interface ReviewerAssignment {
  id: string;
  campaignId: string;
  slot: 0 | 1 | 2;
  reviewerProfileId: string;
  reviewerName: string;
  reviewerCommitment: string | null; // roleKey commitment registered by the reviewer
  status: 'invited' | 'key_registered' | 'removed';
}

export interface EvidenceRecord {
  id: string;
  campaignId: string;
  milestoneId: string;
  position: 0 | 1 | 2;
  fileName: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  sha256: string;
  uploadedBy: string;
  submissionStatus: EvidenceSubmissionStatus;
  commitTxHash: string | null;
  createdAt: string;
}

export interface ChainTransaction {
  id: string;
  campaignId: string;
  milestonePosition: number | null;
  txHash: string;
  circuitName: string;
  operation: string;
  confirmationStatus: ConfirmationStatus;
  blockHeight: number | null;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  campaignId: string | null;
  eventType: string;
  txHash: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

// ───────── AI (advisory only) ─────────

export interface CampaignCopilotResult {
  draft: CampaignDraft;
  budgetAnalysis: { consistent: boolean; issues: string[] };
  missingInformation: string[];
  qualitySuggestions: string[];
  /** Always true; UI must label AI output as a suggestion, not verification. */
  advisory: true;
  source: 'llm' | 'fallback';
}

export interface EvidenceSummaryResult {
  summary: string;
  matchedRequirements: { requirement: string; addressed: 'yes' | 'partly' | 'no'; note: string }[];
  missingDocuments: string[];
  concerns: string[];
  disclaimer: string; // "AI summary — not a verification of authenticity"
  advisory: true;
  source: 'llm' | 'fallback';
}
