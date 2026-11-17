// Row shapes as returned by PostgREST (snake_case). Kept in sync with
// supabase/migrations/*. Column lists in ./columns.ts select exactly these.
import type {
  BudgetLine,
  CampaignAppStatus,
  CampaignCategory,
  ConfirmationStatus,
  EvidenceSubmissionStatus,
  UserRole,
  VerificationStatus,
} from '@/types/domain';

export interface ProfileRow {
  id: string;
  email: string | null;
  display_name: string;
  role: UserRole;
  verification_status: VerificationStatus;
  created_at: string;
}

export interface CampaignRow {
  id: string;
  slug: string;
  title: string;
  category: CampaignCategory;
  summary: string;
  description: string;
  problem_statement: string;
  cover_image_url: string | null;
  organizer_id: string;
  organizer_name: string;
  organizer_bio: string;
  organizer_verification: VerificationStatus;
  target_amount: string;
  token_color: string | null;
  deadline: string;
  review_deadline: string | null;
  chain_campaign_id: string;
  contract_address: string | null;
  deploy_tx_hash: string | null;
  metadata_hash: string | null;
  app_status: CampaignAppStatus;
  network: string;
  budget: BudgetLine[] | null;
  faq: { question: string; answer: string }[] | null;
  organizer_key: string | null;
  admin_key: string | null;
  admin_profile_id: string | null;
  featured: boolean;
  created_at: string;
  /** 0007: optional so pre-0007 fixtures still map. */
  is_demo?: boolean;
  sensitive_beneficiary?: boolean;
  source_urls?: string[] | null;
}

export interface MilestoneRow {
  id: string;
  campaign_id: string;
  position: number;
  title: string;
  description: string;
  allocated_amount: string;
  beneficiary_label: string;
  beneficiary_profile_id: string | null;
  beneficiary_key: string | null;
  evidence_requirements: string[] | null;
}

/** From the reviewer_assignments_public view (reviewer_profile_id is null unless the caller may see it). */
export interface ReviewerRow {
  id: string;
  campaign_id: string;
  slot: number;
  reviewer_profile_id: string | null;
  reviewer_name: string | null;
  reviewer_commitment: string | null;
  status: 'invited' | 'key_registered' | 'removed';
}

/** evidence table / evidence_public view. storage_path is only present on service-role reads. */
export interface EvidenceRow {
  id: string;
  campaign_id: string;
  milestone_id: string;
  position: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  uploaded_by: string;
  submission_status: EvidenceSubmissionStatus;
  commit_tx_hash: string | null;
  created_at: string;
  storage_path?: string;
}

export interface TransactionRow {
  id: string;
  campaign_id: string;
  milestone_position: number | null;
  tx_hash: string;
  circuit_name: string;
  operation: string;
  confirmation_status: ConfirmationStatus;
  block_height: number | string | null;
  created_at: string;
}

export interface AuditEventRow {
  id: string;
  campaign_id: string | null;
  event_type: string;
  tx_hash: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}
