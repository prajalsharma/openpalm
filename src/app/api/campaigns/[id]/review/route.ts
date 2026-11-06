// POST /api/campaigns/[id]/review — admin approves (with 3 reviewers), rejects or requests changes.
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow, loadMilestoneRows, requireStatus, validateReviewerSelection } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { reviewDecisionSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId } = await requireUser(['admin']);
  const body = await parseJsonBody(req, reviewDecisionSchema);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  requireStatus(row, ['submitted'], 'review');

  const now = new Date().toISOString();
  let update: Record<string, unknown>;
  if (body.decision === 'approve') {
    const ids = body.reviewerProfileIds!;
    const [{ data: profiles, error: pErr }, ms] = await Promise.all([
      admin.from('profiles').select('id,role').in('id', [...ids]),
      loadMilestoneRows(admin, id),
    ]);
    if (pErr) dbError('reviewer profiles read', pErr);
    const problem = validateReviewerSelection(
      ids,
      row.organizer_id,
      (profiles ?? []) as { id: string; role: string }[],
      ms.map((m) => m.beneficiary_profile_id),
    );
    if (problem) throw new HttpError(422, 'VALIDATION_ERROR', problem);

    // Replace any previous active assignment, then assign slots 0..2 in the given order.
    const { error: rmErr } = await admin.from('reviewers').update({ status: 'removed' }).eq('campaign_id', id).neq('status', 'removed');
    if (rmErr) dbError('reviewers reset', rmErr);
    const { error: insErr } = await admin
      .from('reviewers')
      .insert(ids.map((pid, slot) => ({ campaign_id: id, slot, reviewer_profile_id: pid, status: 'invited' })));
    if (insErr) dbError('reviewers insert', insErr);
    update = { app_status: 'approved', admin_profile_id: userId, reviewed_at: now, review_note: body.note ?? null };
  } else {
    update = {
      app_status: body.decision === 'reject' ? 'rejected' : 'changes_requested',
      reviewed_at: now,
      review_note: body.note ?? null,
    };
  }

  const { data, error } = await admin
    .from('campaigns')
    .update(update)
    .eq('id', id)
    .eq('app_status', 'submitted')
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('campaign review', error);
  if (!data) throw new HttpError(409, 'INVALID_STATE', 'The campaign changed state; reload and try again.');
  await audit(admin, { campaignId: id, type: `campaign.review.${body.decision}`, actorId: userId });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow) });
});
