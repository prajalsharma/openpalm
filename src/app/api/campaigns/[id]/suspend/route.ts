// POST /api/campaigns/[id]/suspend — admin moderation flag (off-chain only; the on-chain
// cancelCampaign is the admin's own transaction).
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow, requireStatus } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { suspendSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId } = await requireUser(['admin']);
  const body = await parseJsonBody(req, suspendSchema);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  requireStatus(row, ['submitted', 'approved', 'ready_to_deploy', 'live'], 'suspend');
  const { data, error } = await admin
    .from('campaigns')
    .update({ app_status: 'suspended', suspended_reason: body.reason })
    .eq('id', id)
    .eq('app_status', row.app_status)
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('campaign suspend', error);
  if (!data) throw new HttpError(409, 'INVALID_STATE', 'The campaign changed state; reload and try again.');
  await audit(admin, { campaignId: id, type: 'campaign.suspended', actorId: userId, metadata: { from: row.app_status } });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow) });
});
