// POST /api/campaigns/[id]/milestones/[position]/beneficiary — organizer assigns the
// beneficiary profile for a milestone (before deployment). Changing it clears that
// milestone's registered key.
import { MILESTONE_COLUMNS } from '@/lib/database/columns';
import { toMilestone } from '@/lib/database/mappers';
import type { MilestoneRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadActiveReviewers, loadCampaignRow, refreshKeyReadiness, requireStatus } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { beneficiarySchema, positionParam, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string; position: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const p = await ctx.params;
  const id = parseParam(p.id, uuid, 'Campaign');
  const position = parseParam(p.position, positionParam, 'Milestone');
  const { userId } = await requireUser();
  const body = await parseJsonBody(req, beneficiarySchema);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  if (row.organizer_id !== userId) throw new HttpError(403, 'FORBIDDEN', 'Only the organizer can assign beneficiaries.');
  requireStatus(row, ['draft', 'changes_requested', 'submitted', 'approved', 'ready_to_deploy'], 'change beneficiaries');

  const { data: prof, error: pErr } = await admin.from('profiles').select('id').eq('id', body.beneficiaryProfileId).maybeSingle();
  if (pErr) dbError('beneficiary profile read', pErr);
  if (!prof) throw new HttpError(422, 'VALIDATION_ERROR', 'That beneficiary account does not exist.');
  const rv = await loadActiveReviewers(admin, id);
  if (rv.some((r) => r.reviewer_profile_id === body.beneficiaryProfileId)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'A reviewer of this campaign cannot also be a beneficiary.');
  }

  const { data: current, error: cErr } = await admin
    .from('milestones')
    .select('beneficiary_profile_id')
    .eq('campaign_id', id)
    .eq('position', position)
    .maybeSingle();
  if (cErr) dbError('milestone read', cErr);
  if (!current) throw new HttpError(404, 'NOT_FOUND', 'Milestone not found.');
  const changed = current.beneficiary_profile_id !== body.beneficiaryProfileId;

  const { data, error } = changed
    ? await admin
        .from('milestones')
        .update({ beneficiary_profile_id: body.beneficiaryProfileId, beneficiary_key: null })
        .eq('campaign_id', id)
        .eq('position', position)
        .select(MILESTONE_COLUMNS)
        .single()
    : await admin.from('milestones').select(MILESTONE_COLUMNS).eq('campaign_id', id).eq('position', position).single();
  if (error || !data) dbError('beneficiary update', error);
  if (changed) {
    await refreshKeyReadiness(admin, id);
    await audit(admin, { campaignId: id, type: 'milestone.beneficiary_assigned', actorId: userId, metadata: { position } });
  }
  return jsonResponse({ milestone: toMilestone(data as unknown as MilestoneRow) });
});
