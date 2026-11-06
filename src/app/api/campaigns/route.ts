// GET  /api/campaigns   — live campaigns (anyone)
// POST /api/campaigns   — create a draft (any signed-in user; a contributor becomes an organizer on their first draft)
import { CAMPAIGN_COLUMNS, PROFILE_COLUMNS } from '@/lib/database/columns';
import { draftToCampaignColumns, draftToMilestoneRows, toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, randomHex32, randomSlugSuffix } from '@/server/campaigns';
import { reviewDeadlineFor } from '@/server/chain-config';
import { dbError, jsonResponse, parseJsonBody, route, supabaseNotConfigured } from '@/server/http';
import { networkFromEnv } from '@/server/indexer/config';
import { getRepository } from '@/server/repository';
import { campaignDraftSchema, listQuerySchema, slugify } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request) => {
  if (!isSupabaseConfigured()) throw supabaseNotConfigured();
  const sp = new URL(req.url).searchParams;
  const filter = listQuerySchema.parse(Object.fromEntries(sp.entries()));
  const result = await getRepository().listPublicCampaigns(filter);
  return jsonResponse(result);
});

export const POST = route(async (req: Request) => {
  const { userId, profile } = await requireUser();
  const draft = await parseJsonBody(req, campaignDraftSchema);
  const admin = requireAdminClient();

  // First draft promotes a contributor to organizer (admin verifies them at review time).
  let promoted = false;
  if (profile.role === 'contributor') {
    const { data: p, error: pErr } = await admin
      .from('profiles')
      .update({ role: 'organizer' })
      .eq('id', userId)
      .eq('role', 'contributor')
      .select(PROFILE_COLUMNS)
      .maybeSingle();
    if (pErr) dbError('organizer promotion', pErr);
    promoted = Boolean(p);
  }

  const { data, error } = await admin
    .from('campaigns')
    .insert({
      ...draftToCampaignColumns(draft),
      review_deadline: reviewDeadlineFor(draft.deadline),
      slug: `${slugify(draft.title)}-${randomSlugSuffix()}`,
      organizer_id: userId,
      chain_campaign_id: randomHex32(),
      network: networkFromEnv(),
      app_status: 'draft',
    })
    .select(CAMPAIGN_COLUMNS)
    .single();
  if (error || !data) dbError('campaign insert', error);
  const row = data as unknown as CampaignRow;

  const { error: mErr } = await admin.from('milestones').insert(draftToMilestoneRows(row.id, draft));
  if (mErr) {
    await admin.from('campaigns').delete().eq('id', row.id);
    dbError('milestones insert', mErr);
  }
  if (promoted) await audit(admin, { campaignId: null, type: 'profile.became_organizer', actorId: userId, metadata: { campaignId: row.id } });
  await audit(admin, { campaignId: row.id, type: 'campaign.created', actorId: userId });
  return jsonResponse({ campaign: toCampaign(row) }, 201);
});
