// FROZEN SHARED INTERFACE — owned by the lead (Agent 0).
// Server-side read model used by React Server Components.
// Implemented by Agent 2 in src/server/repository.ts as `getRepository()`.
// Every method enforces the caller's permissions (RLS + explicit checks).

import type {
  AuditEvent,
  Campaign,
  CampaignCategory,
  ChainTransaction,
  EvidenceRecord,
  Milestone,
  Profile,
  ReviewerAssignment,
} from './domain';

export interface CampaignListFilter {
  q?: string;
  category?: CampaignCategory;
  sort?: 'featured' | 'newest' | 'ending_soon';
  limit?: number;
  offset?: number;
}

export interface CampaignBundle {
  campaign: Campaign;
  milestones: Milestone[];
  reviewers: ReviewerAssignment[]; // public view: names + slots + whether key registered
  evidence: EvidenceRecord[]; // metadata + hash only; never storage paths for anon users
  transactions: ChainTransaction[];
}

export interface Repository {
  currentProfile(): Promise<Profile | null>;

  // Public (anon) — only appStatus 'live' campaigns
  listPublicCampaigns(filter: CampaignListFilter): Promise<{ items: Campaign[]; total: number }>;
  getCampaignBySlug(slug: string): Promise<CampaignBundle | null>;
  getCampaignByAddress(contractAddress: string): Promise<CampaignBundle | null>;

  // Organizer
  listMyCampaigns(): Promise<Campaign[]>;

  // Reviewer
  listMyReviewAssignments(): Promise<(ReviewerAssignment & { campaign: Campaign })[]>;

  // Admin
  listCampaignsForAdmin(status?: Campaign['appStatus']): Promise<Campaign[]>;
  listProfilesForAdmin(): Promise<Profile[]>;
  listAuditEvents(campaignId?: string, limit?: number): Promise<AuditEvent[]>;
}
