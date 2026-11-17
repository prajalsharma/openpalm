import type { CircuitName } from '@/lib/chain/types';

export type { CircuitName };
export type ConfirmationStatusLike = 'pending' | 'finalized' | 'failed';

export const CIRCUIT_NAMES = [
  'deploy',
  'mint',
  'submitContribution',
  'finalizeFunding',
  'submitMilestoneEvidence',
  'approveMilestone',
  'rejectMilestone',
  'claimMilestoneCoin',
  'refundContribution',
  'completeCampaign',
  'cancelCampaign',
  'expireCampaign',
] as const satisfies readonly CircuitName[];

export const OPERATION_LABELS: Record<CircuitName, string> = {
  deploy: 'Contract deployed',
  mint: 'Test tokens minted',
  submitContribution: 'Contribution',
  finalizeFunding: 'Funding finalized',
  submitMilestoneEvidence: 'Evidence committed',
  approveMilestone: 'Milestone approval',
  rejectMilestone: 'Milestone rejection',
  claimMilestoneCoin: 'Milestone payout',
  refundContribution: 'Refund',
  completeCampaign: 'Campaign completed',
  cancelCampaign: 'Campaign cancelled',
  expireCampaign: 'Campaign expired',
  registerCampaign: 'Campaign registered',
  settle: 'Campaign settled',
  cancel: 'Pledge returned',
  withdraw: 'Organiser withdrawal',
  withdrawFees: 'Platform fee withdrawal',
  suspend: 'Campaign suspended',
  resume: 'Campaign resumed',
  expire: 'Campaign expired',
  submitEvidence: 'Evidence committed',
  attest: 'Reviewer attestation',
};
