// POST /api/campaigns/[id]/submit — organizer sends the draft for admin review.
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { rowsToDraft, toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow, loadMilestoneRows, requireStatus } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseParam, route } from '@/server/http';
import { campaignDraftSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (_req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId } = await requireUser();
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  if (row.organizer_id !== userId) throw new HttpError(403, 'FORBIDDEN', 'Only the organizer can submit this campaign.');
  requireStatus(row, ['draft', 'changes_requested'], 'submit');

  const ms = await loadMilestoneRows(admin, id);
  const check = campaignDraftSchema.safeParse(rowsToDraft(row, ms));
  if (!check.success) {
    const first = check.error.issues[0];
    throw new HttpError(422, 'VALIDATION_ERROR', `Fix the campaign before submitting: ${first?.path.join('.')}: ${first?.message}`, {
      issues: check.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }

  const { data, error } = await admin
    .from('campaigns')
    .update({ app_status: 'submitted', submitted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('app_status', row.app_status)
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('campaign submit', error);
  if (!data) throw new HttpError(409, 'INVALID_STATE', 'The campaign changed state; reload and try again.');
  await audit(admin, { campaignId: id, type: 'campaign.submitted', actorId: userId });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow) });
});
