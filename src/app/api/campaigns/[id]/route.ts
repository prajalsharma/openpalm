// GET   /api/campaigns/[slug]  — CampaignBundle (anyone; RLS decides visibility). A campaign uuid also works.
// PATCH /api/campaigns/[id]    — edit own draft / changes_requested campaign (organizer)
// Next.js needs one dynamic segment name per level, so the folder is [id].
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { draftToCampaignColumns, rowsToDraft, toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow, loadMilestoneRows, requireStatus } from '@/server/campaigns';
import { reviewDeadlineFor } from '@/server/chain-config';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route, supabaseNotConfigured } from '@/server/http';
import { createRepositoryWithClient } from '@/server/repository';
import { campaignDraftPatchSchema, campaignDraftSchema, uuid } from '@/server/schemas';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const slugOrId = z.string().regex(/^[a-z0-9-]{3,96}$/);

export const GET = route(async (_req: Request, ctx: Ctx) => {
  if (!isSupabaseConfigured()) throw supabaseNotConfigured();
  const key = parseParam((await ctx.params).id, slugOrId, 'Campaign');
  const client = await createSupabaseServerClient();
  if (!client) throw supabaseNotConfigured();
  const repo = createRepositoryWithClient(client);
  let bundle = await repo.getCampaignBySlug(key);
  if (!bundle && uuid.safeParse(key).success) {
    const { data } = await client.from('campaigns').select('slug').eq('id', key).maybeSingle();
    if (data?.slug) bundle = await repo.getCampaignBySlug(data.slug as string);
  }
  if (!bundle) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  return jsonResponse(bundle);
});

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId } = await requireUser();
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  if (row.organizer_id !== userId) throw new HttpError(403, 'FORBIDDEN', 'Only the organizer can edit this campaign.');
  requireStatus(row, ['draft', 'changes_requested'], 'edit the campaign');

  const patch = await parseJsonBody(req, campaignDraftPatchSchema);
  const ms = await loadMilestoneRows(admin, id);
  const merged = campaignDraftSchema.parse({ ...rowsToDraft(row, ms), ...patch });

  const { data, error } = await admin
    .from('campaigns')
    .update({ ...draftToCampaignColumns(merged), review_deadline: reviewDeadlineFor(merged.deadline) })
    .eq('id', id)
    .in('app_status', ['draft', 'changes_requested'])
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('campaign update', error);
  if (!data) throw new HttpError(409, 'INVALID_STATE', 'The campaign changed state while you were editing.');

  if (patch.milestones) {
    for (const m of merged.milestones) {
      const { error: mErr } = await admin
        .from('milestones')
        .update({
          title: m.title,
          description: m.description,
          allocated_amount: m.allocatedAmount,
          beneficiary_label: m.beneficiaryLabel,
          evidence_requirements: m.evidenceRequirements,
        })
        .eq('campaign_id', id)
        .eq('position', m.position);
      if (mErr) dbError('milestone update', mErr);
    }
  }
  await audit(admin, { campaignId: id, type: 'campaign.edited', actorId: userId });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow) });
});
