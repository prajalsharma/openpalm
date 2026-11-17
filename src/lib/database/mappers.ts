// Row ↔ domain mappers. Pure functions, unit-tested in tests/api/mappers.test.ts.
import type {
  AuditEvent,
  Campaign,
  CampaignDraft,
  ChainTransaction,
  EvidenceRecord,
  Milestone,
  Profile,
  ReviewerAssignment,
} from '@/types/domain';
import type {
  AuditEventRow,
  CampaignRow,
  EvidenceRow,
  MilestoneRow,
  ProfileRow,
  ReviewerRow,
  TransactionRow,
} from './rows';

const EVIDENCE_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;

function slot(n: number): 0 | 1 | 2 {
  if (n === 0 || n === 1 || n === 2) return n;
  throw new Error(`invalid milestone/slot position ${n}`);
}

function numOrNull(v: number | string | null): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toProfile(r: ProfileRow): Profile {
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    role: r.role,
    verificationStatus: r.verification_status,
    createdAt: r.created_at,
  };
}

/** Always sets the 0007 flags (isDemo, sensitiveBeneficiary, sourceUrls). */
export function toCampaign(r: CampaignRow): Campaign {
  return {
    isDemo: r.is_demo ?? false,
    sensitiveBeneficiary: r.sensitive_beneficiary ?? false,
    sourceUrls: Array.isArray(r.source_urls) ? r.source_urls : [],
    id: r.id,
    slug: r.slug,
    title: r.title,
    category: r.category,
    summary: r.summary,
    description: r.description,
    problemStatement: r.problem_statement,
    coverImageUrl: r.cover_image_url,
    organizerId: r.organizer_id,
    organizerName: r.organizer_name,
    organizerVerification: r.organizer_verification,
    targetAmount: r.target_amount,
    tokenColor: r.token_color,
    deadline: new Date(r.deadline).toISOString(),
    chainCampaignId: r.chain_campaign_id,
    contractAddress: r.contract_address,
    metadataHash: r.metadata_hash,
    appStatus: r.app_status,
    network: r.network,
    budget: Array.isArray(r.budget) ? r.budget : [],
    faq: Array.isArray(r.faq) ? r.faq : [],
    createdAt: r.created_at,
  };
}

export function toMilestone(r: MilestoneRow): Milestone {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    position: slot(r.position),
    title: r.title,
    description: r.description,
    allocatedAmount: r.allocated_amount,
    beneficiaryLabel: r.beneficiary_label,
    beneficiaryProfileId: r.beneficiary_profile_id,
    beneficiaryKey: r.beneficiary_key,
    evidenceRequirements: r.evidence_requirements ?? [],
  };
}

/**
 * reviewerProfileId is '' when the viewer is not allowed to see it (public view).
 * The public view never exposes reviewer profile ids to anon or unrelated users.
 */
export function toReviewerAssignment(r: ReviewerRow): ReviewerAssignment {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    slot: slot(r.slot),
    reviewerProfileId: r.reviewer_profile_id ?? '',
    reviewerName: r.reviewer_name ?? 'Reviewer',
    reviewerCommitment: r.reviewer_commitment,
    status: r.status,
  };
}

export function toEvidenceRecord(r: EvidenceRow): EvidenceRecord {
  const mime = (EVIDENCE_MIME as readonly string[]).includes(r.mime_type)
    ? (r.mime_type as EvidenceRecord['mimeType'])
    : 'application/pdf';
  return {
    id: r.id,
    campaignId: r.campaign_id,
    milestoneId: r.milestone_id,
    position: slot(r.position),
    fileName: r.file_name,
    mimeType: mime,
    sizeBytes: Number(r.size_bytes),
    sha256: r.sha256,
    uploadedBy: r.uploaded_by,
    submissionStatus: r.submission_status,
    commitTxHash: r.commit_tx_hash,
    createdAt: r.created_at,
  };
}

export function toChainTransaction(r: TransactionRow): ChainTransaction {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    milestonePosition: r.milestone_position,
    txHash: r.tx_hash,
    circuitName: r.circuit_name,
    operation: r.operation,
    confirmationStatus: r.confirmation_status,
    blockHeight: numOrNull(r.block_height),
    createdAt: r.created_at,
  };
}

export function toAuditEvent(r: AuditEventRow): AuditEvent {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    eventType: r.event_type,
    txHash: r.tx_hash,
    metadata: r.metadata ?? {},
    createdAt: r.created_at,
  };
}

/** Columns an organizer may set from a CampaignDraft (insert or patch). */
export function draftToCampaignColumns(d: CampaignDraft) {
  return {
    title: d.title,
    category: d.category,
    summary: d.summary,
    description: d.description,
    problem_statement: d.problemStatement,
    target_amount: d.targetAmount,
    deadline: new Date(d.deadline).toISOString(),
    budget: d.budget,
    faq: d.faq,
    cover_image_url: d.coverImageUrl ?? null,
    organizer_name: d.organizerName,
    organizer_bio: d.organizerBio,
  };
}

export function draftToMilestoneRows(campaignId: string, d: CampaignDraft) {
  return d.milestones.map((m) => ({
    campaign_id: campaignId,
    position: m.position,
    title: m.title,
    description: m.description,
    allocated_amount: m.allocatedAmount,
    beneficiary_label: m.beneficiaryLabel,
    evidence_requirements: m.evidenceRequirements,
  }));
}

/** Rebuild a full CampaignDraft from stored rows (used to merge PATCH bodies). */
export function rowsToDraft(c: CampaignRow, ms: MilestoneRow[]): CampaignDraft {
  const byPos = [0, 1, 2].map((p) => {
    const m = ms.find((x) => x.position === p);
    if (!m) throw new Error(`campaign ${c.id} is missing milestone ${p}`);
    return {
      position: slot(m.position),
      title: m.title,
      description: m.description,
      allocatedAmount: m.allocated_amount,
      evidenceRequirements: m.evidence_requirements ?? [],
      beneficiaryLabel: m.beneficiary_label,
    };
  }) as CampaignDraft['milestones'];
  const draft: CampaignDraft = {
    title: c.title,
    category: c.category,
    summary: c.summary,
    description: c.description,
    problemStatement: c.problem_statement,
    targetAmount: c.target_amount,
    deadline: new Date(c.deadline).toISOString(),
    budget: Array.isArray(c.budget) ? c.budget : [],
    milestones: byPos,
    faq: Array.isArray(c.faq) ? c.faq : [],
    organizerName: c.organizer_name,
    organizerBio: c.organizer_bio,
  };
  if (c.cover_image_url) draft.coverImageUrl = c.cover_image_url;
  return draft;
}
