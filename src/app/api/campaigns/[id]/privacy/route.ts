// PATCH /api/campaigns/[id]/privacy { sensitiveBeneficiary: boolean }
//   Organiser (any status) may switch protection ON; switching it OFF is allowed
//   for the organiser only while draft/changes_requested, and for admins always.
//   When ON, evidence and milestone beneficiary details are reviewer/admin-only
//   (enforced in Postgres by 0007; this route only sets the flag).
import { z } from 'zod';
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const bodySchema = z.object({ sensitiveBeneficiary: z.boolean() }).strict();

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId, profile } = await requireUser();
  const body = await parseJsonBody(req, bodySchema, 1024);
  const admin = requireAdminClient();
  const row = (await loadCampaignRow(admin, id)) as CampaignRow;
  const isAdmin = profile.role === 'admin';
  if (!isAdmin && row.organizer_id !== userId) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  const lifting = row.sensitive_beneficiary && !body.sensitiveBeneficiary;
  if (lifting && !isAdmin && !['draft', 'changes_requested'].includes(row.app_status)) {
    throw new HttpError(403, 'FORBIDDEN', 'Only an admin can lift beneficiary protection after submission.');
  }
  const { data, error } = await admin
    .from('campaigns')
    .update({ sensitive_beneficiary: body.sensitiveBeneficiary })
    .eq('id', id)
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('privacy update', error);
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  await audit(admin, { campaignId: id, type: 'campaign.privacy_updated', actorId: userId, metadata: { sensitiveBeneficiary: body.sensitiveBeneficiary } });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow) });
});
