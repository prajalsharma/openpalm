import type { CampaignCategory, CampaignAppStatus, VerificationStatus } from '@/types/domain';
import type { CampaignStatusName, CircuitName, MilestoneStatusName, TxStage } from '@/lib/chain/types';
import type { OfferStatus } from '@/types/offers';

export type Tone = 'neutral' | 'accent' | 'verified' | 'pending' | 'danger' | 'muted';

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
  FUNDED: { label: 'Fully funded', tone: 'verified' },
  IN_PROGRESS: { label: 'Milestones underway', tone: 'accent' },
  COMPLETED: { label: 'Completed', tone: 'verified' },
  FAILED_REFUNDABLE: { label: 'Target missed, refunds open', tone: 'danger' },
  CANCELLED: { label: 'Cancelled, refunds open', tone: 'danger' },
};

export const MILESTONE_STATUS: Record<MilestoneStatusName, { label: string; tone: Tone }> = {
  LOCKED: { label: 'Locked', tone: 'muted' },
  EVIDENCE_SUBMITTED: { label: 'In review', tone: 'pending' },
  APPROVED: { label: 'Approved', tone: 'verified' },
  REJECTED: { label: 'Evidence rejected', tone: 'danger' },
  RELEASED: { label: 'Released', tone: 'verified' },
};

export const APP_STATUS: Record<CampaignAppStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'muted' },
  submitted: { label: 'Waiting for review', tone: 'pending' },
  changes_requested: { label: 'Changes requested', tone: 'pending' },
  approved: { label: 'Approved, keys pending', tone: 'pending' },
  ready_to_deploy: { label: 'Ready to deploy', tone: 'pending' },
  live: { label: 'Live', tone: 'verified' },
  rejected: { label: 'Rejected', tone: 'danger' },
  suspended: { label: 'Suspended', tone: 'danger' },
};

export const VERIFICATION: Record<VerificationStatus, { label: string; tone: Tone }> = {
  verified: { label: 'Verified organiser', tone: 'verified' },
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
  deploy: 'Contract deployed',
  mint: 'Test tokens minted',
  submitContribution: 'Gift',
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
  undeployed: 'Local test network',
  preview: 'Preview test network',
  preprod: 'Pre-production test network',
};

export const MILESTONE_NAMES = ['First milestone', 'Second milestone', 'Third milestone'] as const;

/** Offer File pledge status. Status colours are used only here and in campaign/milestone states. */
export const OFFER_STATUS: Record<OfferStatus, { label: string; tone: Tone; hint: string }> = {
  RECEIVED: { label: 'Received', tone: 'muted', hint: 'The offer board has the pledge and is checking it.' },
  DECODING: { label: 'Checking', tone: 'muted', hint: 'The offer board is reading the pledge.' },
  VERIFYING: { label: 'Checking', tone: 'muted', hint: 'The offer board is checking the proof.' },
  ROOT_PENDING: { label: 'Waiting for the chain', tone: 'pending', hint: 'The pledge cites a chain state the network has not confirmed yet.' },
  LIVE: { label: 'Live', tone: 'accent', hint: 'Backed by an unspent coin. It can settle.' },
  SETTLEMENT_PENDING: { label: 'Settling', tone: 'pending', hint: 'Included in a settlement that is being confirmed.' },
  SETTLED: { label: 'Settled', tone: 'verified', hint: 'Settled on chain. The funds moved to the campaign.' },
  CONSUMED: { label: 'Ended', tone: 'muted', hint: 'Its coin was spent elsewhere, so this pledge ended on its own.' },
  EXPIRED: { label: 'Expired', tone: 'muted', hint: 'The chain state it cites is too old to settle.' },
  INVALID: { label: 'Invalid', tone: 'danger', hint: 'The pledge failed a check and can never settle.' },
  REJECTED: { label: 'Rejected', tone: 'danger', hint: 'The offer board refused this pledge.' },
};

/** The four pledge figures, each with its one-line plain definition. Order is fixed everywhere. */
export const PLEDGE_FIGURES = [
  { key: 'grossPledged', label: 'Gross pledged', def: 'Every open pledge added up. Funds pledged to several causes count once per pledge.' },
  { key: 'uniqueBacking', label: 'Unique backing', def: 'What can actually arrive. Each backing coin is counted once.' },
  { key: 'overlapping', label: 'Overlapping', def: 'Part of unique backing also pledged to other campaigns. It may settle there first.' },
  { key: 'settled', label: 'Settled', def: 'Read from the chain. Money that has already moved to the campaign.' },
] as const;
