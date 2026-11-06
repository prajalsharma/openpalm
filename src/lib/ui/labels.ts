import type { CampaignCategory, CampaignAppStatus, VerificationStatus } from '@/types/domain';
import type { CampaignStatusName, CircuitName, MilestoneStatusName, TxStage } from '@/lib/chain/types';

export type Tone = 'neutral' | 'accent' | 'pending' | 'danger' | 'muted';

export const CATEGORIES: { value: CampaignCategory; label: string; blurb: string }[] = [
  { value: 'medical', label: 'Medical', blurb: 'Treatment, surgery and recovery costs' },
  { value: 'emergency', label: 'Emergency', blurb: 'Urgent relief after a crisis' },
  { value: 'community', label: 'Community', blurb: 'Local projects and shared spaces' },
  { value: 'humanitarian', label: 'Humanitarian', blurb: 'Aid for displaced and affected people' },
];

export function categoryLabel(c: CampaignCategory): string {
  return CATEGORIES.find((x) => x.value === c)?.label ?? c;
}

export const CAMPAIGN_STATUS: Record<CampaignStatusName, { label: string; tone: Tone }> = {
  FUNDING: { label: 'Raising funds', tone: 'accent' },
  FUNDED: { label: 'Fully funded', tone: 'accent' },
  IN_PROGRESS: { label: 'Milestones underway', tone: 'accent' },
  COMPLETED: { label: 'Completed', tone: 'neutral' },
  FAILED_REFUNDABLE: { label: 'Target missed, refunds open', tone: 'danger' },
  CANCELLED: { label: 'Cancelled, refunds open', tone: 'danger' },
};

export const MILESTONE_STATUS: Record<MilestoneStatusName, { label: string; tone: Tone }> = {
  LOCKED: { label: 'Locked', tone: 'muted' },
  EVIDENCE_SUBMITTED: { label: 'In review', tone: 'pending' },
  APPROVED: { label: 'Approved', tone: 'accent' },
  REJECTED: { label: 'Evidence rejected', tone: 'danger' },
  RELEASED: { label: 'Released', tone: 'accent' },
};

export const APP_STATUS: Record<CampaignAppStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'muted' },
  submitted: { label: 'Waiting for review', tone: 'pending' },
  changes_requested: { label: 'Changes requested', tone: 'pending' },
  approved: { label: 'Approved, keys pending', tone: 'pending' },
  ready_to_deploy: { label: 'Ready to deploy', tone: 'pending' },
  live: { label: 'Live', tone: 'accent' },
  rejected: { label: 'Rejected', tone: 'danger' },
  suspended: { label: 'Suspended', tone: 'danger' },
};

export const VERIFICATION: Record<VerificationStatus, { label: string; tone: Tone }> = {
  verified: { label: 'Verified organizer', tone: 'accent' },
  pending: { label: 'Verification pending', tone: 'pending' },
  unverified: { label: 'Not verified', tone: 'muted' },
  rejected: { label: 'Verification declined', tone: 'danger' },
};

export const TX_STAGES: { stage: TxStage; label: string }[] = [
  { stage: 'building', label: 'Building' },
  { stage: 'proving', label: 'Proving' },
  { stage: 'awaiting-signature', label: 'Signing' },
  { stage: 'submitting', label: 'Submitting' },
  { stage: 'confirming', label: 'Confirming' },
  { stage: 'finalized', label: 'Finalized' },
];

export const TX_STAGE_HINT: Record<TxStage, string> = {
  building: 'Preparing the transaction.',
  proving: 'Creating a zero-knowledge proof. This can take a minute.',
  'awaiting-signature': 'Approve the transaction in your wallet.',
  submitting: 'Sending it to the network.',
  confirming: 'Waiting for the network to confirm it.',
  finalized: 'Confirmed on chain.',
};

export const CIRCUIT_LABEL: Record<CircuitName | string, string> = {
  deploy: 'Escrow deployed',
  mint: 'Test tokens minted',
  submitContribution: 'Contribution',
  finalizeFunding: 'Funding finalized',
  submitMilestoneEvidence: 'Evidence committed',
  approveMilestone: 'Reviewer approved',
  rejectMilestone: 'Reviewer rejected',
  claimMilestoneCoin: 'Payout claimed',
  refundContribution: 'Refund',
  completeCampaign: 'Campaign completed',
  cancelCampaign: 'Campaign cancelled',
  expireCampaign: 'Funds unlocked after review deadline',
};

export const NETWORK_LABEL: Record<string, string> = {
  undeployed: 'Local devnet',
  preview: 'Midnight Preview',
  preprod: 'Midnight Preprod',
};

export const MILESTONE_NAMES = ['First milestone', 'Second milestone', 'Third milestone'] as const;
