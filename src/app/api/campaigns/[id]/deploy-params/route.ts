// GET /api/campaigns/[id]/deploy-params — admin: exact CampaignEscrow constructor args
// (bigints as decimal strings). Also stores the metadata commitment on the campaign.
import { requireAdminClient, requireUser } from '@/server/auth';
import { buildDeployParams, loadActiveReviewers, loadCampaignRow, loadMilestoneRows, requireStatus } from '@/server/campaigns';
import { serializeDeployParams } from '@/server/chain';
import { requireTokenColor, reviewDeadlineFor } from '@/server/chain-config';
import { dbError, jsonResponse, parseParam, route } from '@/server/http';
import { uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  await requireUser(['admin']);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  requireStatus(row, ['ready_to_deploy'], 'prepare deployment');
  const [ms, rv] = await Promise.all([loadMilestoneRows(admin, id), loadActiveReviewers(admin, id)]);
  const reviewDeadline = row.review_deadline ?? reviewDeadlineFor(row.deadline);
  const params = buildDeployParams(row, ms, rv, { tokenColor: await requireTokenColor(), reviewDeadline });
  if (row.metadata_hash !== params.metadataCommitment || row.review_deadline !== reviewDeadline) {
    const { error } = await admin
      .from('campaigns')
      .update({ metadata_hash: params.metadataCommitment, review_deadline: reviewDeadline })
      .eq('id', id);
    if (error) dbError('metadata hash update', error);
  }
  return jsonResponse(serializeDeployParams(params));
});
