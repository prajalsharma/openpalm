// Server-side read model for React Server Components (frozen interface:
// src/types/repository.ts). Every read runs through the cookie-bound client,
// so Postgres RLS decides what the caller sees; admin-only lists additionally
// check the role explicitly.
//
// Supabase not configured → `configured === false` and every method returns
// an empty result (null / [] / { items: [], total: 0 }). No fake data. Pages
// should check `repo.configured` and render a "not configured" state.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuditEvent, Campaign, Profile, ReviewerAssignment } from '@/types/domain';
import type { CampaignBundle, CampaignListFilter, Repository } from '@/types/repository';
import {
  AUDIT_EVENT_COLUMNS,
  CAMPAIGN_COLUMNS,
  EVIDENCE_COLUMNS,
  MILESTONE_COLUMNS,
  PROFILE_COLUMNS,
  REVIEWER_PUBLIC_COLUMNS,
  TRANSACTION_COLUMNS,
} from '@/lib/database/columns';
import {
  toAuditEvent,
  toCampaign,
  toChainTransaction,
  toEvidenceRecord,
  toMilestone,
  toProfile,
  toReviewerAssignment,
} from '@/lib/database/mappers';
import type {
  AuditEventRow,
  CampaignRow,
  EvidenceRow,
  MilestoneRow,
  ProfileRow,
  ReviewerRow,
  TransactionRow,
} from '@/lib/database/rows';
import { createSupabaseServerClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { sanitizeSearch } from './schemas';

export interface OpenPalmRepository extends Repository {
  /** false when Supabase env vars are missing; every method then returns empty results. */
  readonly configured: boolean;
}

type ClientFactory = () => Promise<SupabaseClient | null>;

function logDb(context: string, err: { code?: string; message?: string }) {
  console.error(`[repository] ${context}`, err.code ?? '', (err.message ?? '').slice(0, 200));
}

class SupabaseRepository implements OpenPalmRepository {
  readonly configured = true;
  private clientPromise: Promise<SupabaseClient | null> | null = null;

  constructor(private readonly factory: ClientFactory) {}

  private async db(): Promise<SupabaseClient> {
    this.clientPromise ??= this.factory();
    const c = await this.clientPromise;
    if (!c) throw new Error('Supabase client unavailable');
    return c;
  }

  async currentProfile(): Promise<Profile | null> {
    const db = await this.db();
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) return null;
    const { data, error } = await db.from('profiles').select(PROFILE_COLUMNS).eq('id', auth.user.id).maybeSingle();
    if (error) {
      logDb('currentProfile', error);
      return null;
    }
    return data ? toProfile(data as unknown as ProfileRow) : null;
  }

  async listPublicCampaigns(filter: CampaignListFilter): Promise<{ items: Campaign[]; total: number }> {
    const db = await this.db();
    const limit = Math.min(Math.max(filter.limit ?? 12, 1), 50);
    const offset = Math.min(Math.max(filter.offset ?? 0, 0), 10_000);
    let q = db.from('campaigns').select(CAMPAIGN_COLUMNS, { count: 'exact' }).eq('app_status', 'live');
    if (filter.category) q = q.eq('category', filter.category);
    const search = sanitizeSearch(filter.q);
    if (search) q = q.or(`title.ilike.%${search}%,summary.ilike.%${search}%`);
    switch (filter.sort) {
      case 'newest':
        q = q.order('live_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
        break;
      case 'ending_soon':
        q = q.gte('deadline', new Date().toISOString()).order('deadline', { ascending: true });
        break;
      default:
        q = q.order('featured', { ascending: false }).order('live_at', { ascending: false, nullsFirst: false });
    }
    const { data, error, count } = await q.range(offset, offset + limit - 1);
    if (error) {
      logDb('listPublicCampaigns', error);
      return { items: [], total: 0 };
    }
    return { items: ((data ?? []) as unknown as CampaignRow[]).map(toCampaign), total: count ?? 0 };
  }

  private async bundle(row: CampaignRow): Promise<CampaignBundle> {
    const db = await this.db();
    const [ms, rv, ev, tx] = await Promise.all([
      // Masked view (0007): beneficiary details withheld on sensitive campaigns unless reviewer/admin.
      db.from('milestones_public').select(MILESTONE_COLUMNS).eq('campaign_id', row.id).order('position'),
      db.from('reviewer_assignments_public').select(REVIEWER_PUBLIC_COLUMNS).eq('campaign_id', row.id).order('slot'),
      db
        .from('evidence_public')
        .select(EVIDENCE_COLUMNS)
        .eq('campaign_id', row.id)
        .order('position')
        .order('created_at', { ascending: false }),
      db
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('campaign_id', row.id)
        .order('created_at', { ascending: false })
        .limit(200),
    ]);
    for (const [name, r] of [['milestones', ms], ['reviewers', rv], ['evidence', ev], ['transactions', tx]] as const) {
      if (r.error) logDb(`bundle.${name}`, r.error);
    }
    return {
      campaign: toCampaign(row),
      milestones: ((ms.data ?? []) as unknown as MilestoneRow[]).map(toMilestone),
      reviewers: ((rv.data ?? []) as unknown as ReviewerRow[]).map(toReviewerAssignment),
      evidence: ((ev.data ?? []) as unknown as EvidenceRow[]).map(toEvidenceRecord),
      transactions: ((tx.data ?? []) as unknown as TransactionRow[]).map(toChainTransaction),
    };
  }

  async getCampaignBySlug(slug: string): Promise<CampaignBundle | null> {
    if (!/^[a-z0-9-]{3,96}$/.test(slug)) return null;
    const db = await this.db();
    const { data, error } = await db.from('campaigns').select(CAMPAIGN_COLUMNS).eq('slug', slug).maybeSingle();
    if (error) {
      logDb('getCampaignBySlug', error);
      return null;
    }
    return data ? this.bundle(data as unknown as CampaignRow) : null;
  }

  async getCampaignByAddress(contractAddress: string): Promise<CampaignBundle | null> {
    const addr = contractAddress.trim().toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{64}$/.test(addr)) return null;
    const db = await this.db();
    const { data, error } = await db.from('campaigns').select(CAMPAIGN_COLUMNS).eq('contract_address', addr).maybeSingle();
    if (error) {
      logDb('getCampaignByAddress', error);
      return null;
    }
    return data ? this.bundle(data as unknown as CampaignRow) : null;
  }

  async listMyCampaigns(): Promise<Campaign[]> {
    const db = await this.db();
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) return [];
    const { data, error } = await db
      .from('campaigns')
      .select(CAMPAIGN_COLUMNS)
      .eq('organizer_id', auth.user.id)
      .order('created_at', { ascending: false });
    if (error) {
      logDb('listMyCampaigns', error);
      return [];
    }
    return ((data ?? []) as unknown as CampaignRow[]).map(toCampaign);
  }

  async listMyReviewAssignments(): Promise<(ReviewerAssignment & { campaign: Campaign })[]> {
    const db = await this.db();
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) return [];
    const { data, error } = await db
      .from('reviewer_assignments_public')
      .select(REVIEWER_PUBLIC_COLUMNS)
      .eq('reviewer_profile_id', auth.user.id);
    if (error) {
      logDb('listMyReviewAssignments', error);
      return [];
    }
    const rows = (data ?? []) as unknown as ReviewerRow[];
    if (rows.length === 0) return [];
    const { data: cs, error: cErr } = await db
      .from('campaigns')
      .select(CAMPAIGN_COLUMNS)
      .in('id', rows.map((r) => r.campaign_id));
    if (cErr) {
      logDb('listMyReviewAssignments.campaigns', cErr);
      return [];
    }
    const byId = new Map(((cs ?? []) as unknown as CampaignRow[]).map((c) => [c.id, toCampaign(c)]));
    return rows
      .filter((r) => byId.has(r.campaign_id))
      .map((r) => ({ ...toReviewerAssignment(r), campaign: byId.get(r.campaign_id)! }));
  }

  private async isAdmin(): Promise<boolean> {
    const p = await this.currentProfile();
    return p?.role === 'admin';
  }

  async listCampaignsForAdmin(status?: Campaign['appStatus']): Promise<Campaign[]> {
    if (!(await this.isAdmin())) return [];
    const db = await this.db();
    let q = db.from('campaigns').select(CAMPAIGN_COLUMNS).order('created_at', { ascending: false }).limit(500);
    if (status) q = q.eq('app_status', status);
    const { data, error } = await q;
    if (error) {
      logDb('listCampaignsForAdmin', error);
      return [];
    }
    return ((data ?? []) as unknown as CampaignRow[]).map(toCampaign);
  }

  async listProfilesForAdmin(): Promise<Profile[]> {
    if (!(await this.isAdmin())) return [];
    const db = await this.db();
    const { data, error } = await db.from('profiles').select(PROFILE_COLUMNS).order('created_at', { ascending: false }).limit(1000);
    if (error) {
      logDb('listProfilesForAdmin', error);
      return [];
    }
    return ((data ?? []) as unknown as ProfileRow[]).map(toProfile);
  }

  /** RLS-scoped: admins see everything; others see events of campaigns they can read. */
  async listAuditEvents(campaignId?: string, limit = 100): Promise<AuditEvent[]> {
    const db = await this.db();
    let q = db
      .from('audit_events')
      .select(AUDIT_EVENT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(Math.min(Math.max(limit, 1), 500));
    if (campaignId) q = q.eq('campaign_id', campaignId);
    const { data, error } = await q;
    if (error) {
      logDb('listAuditEvents', error);
      return [];
    }
    return ((data ?? []) as unknown as AuditEventRow[]).map(toAuditEvent);
  }
}

class UnconfiguredRepository implements OpenPalmRepository {
  readonly configured = false;
  async currentProfile() {
    return null;
  }
  async listPublicCampaigns() {
    return { items: [], total: 0 };
  }
  async getCampaignBySlug() {
    return null;
  }
  async getCampaignByAddress() {
    return null;
  }
  async listMyCampaigns() {
    return [];
  }
  async listMyReviewAssignments() {
    return [];
  }
  async listCampaignsForAdmin() {
    return [];
  }
  async listProfilesForAdmin() {
    return [];
  }
  async listAuditEvents() {
    return [];
  }
}

/**
 * Per-request repository. Create one per Server Component render
 * (it binds to the request's cookies). `repo.configured` tells you whether
 * Supabase is set up.
 */
export function getRepository(): OpenPalmRepository {
  if (!isSupabaseConfigured()) return new UnconfiguredRepository();
  return new SupabaseRepository(createSupabaseServerClient);
}

/** For tests / scripts: a repository over an explicit client. */
export function createRepositoryWithClient(client: SupabaseClient): OpenPalmRepository {
  return new SupabaseRepository(async () => client);
}
