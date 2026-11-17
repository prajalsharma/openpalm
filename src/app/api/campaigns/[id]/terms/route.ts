// PATCH /api/campaigns/[id]/terms — pledge terms for the registry.
// Organizer while draft/changes_requested; admin until the campaign is registered.
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { CAMPAIGN_TERMS_COLUMNS, type CampaignTermsRow } from '@/lib/offer-indexer/terms';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { pledgeTermsSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId, profile } = await requireUser();
  const body = await parseJsonBody(req, pledgeTermsSchema, 4096);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  const isAdmin = profile.role === 'admin';
  const isOrganizer = row.organizer_id === userId;
  const editable = isAdmin
    ? ['draft', 'submitted', 'changes_requested', 'approved', 'ready_to_deploy'].includes(row.app_status)
    : isOrganizer && ['draft', 'changes_requested'].includes(row.app_status);
  if (!isAdmin && !isOrganizer) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  if (!editable) throw new HttpError(409, 'INVALID_STATE', `Terms cannot change while the campaign is ${row.app_status.replace(/_/g, ' ')}.`);
  const { data: t } = await admin.from('campaigns').select(CAMPAIGN_TERMS_COLUMNS).eq('id', id).maybeSingle();
  if ((t as CampaignTermsRow | null)?.registry_address) throw new HttpError(409, 'INVALID_STATE', 'Terms are fixed once the campaign is registered on chain.');
  const target = BigInt(body.targetFunding ?? row.target_amount);
  if (BigInt(body.minPledge) > target) throw new HttpError(422, 'VALIDATION_ERROR', 'minPledge cannot exceed the target.');
  const { data, error } = await admin
    .from('campaigns')
    .update({
      price_num: body.priceNum,
      price_den: body.priceDen,
      min_pledge: body.minPledge,
      max_pledge: body.maxPledge ?? null,
      self_serve_threshold: body.selfServeThreshold,
      target_funding: body.targetFunding ?? null,
      ...(body.allocationSymbol ? { allocation_symbol: body.allocationSymbol } : {}),
    })
    .eq('id', id)
    .eq('app_status', row.app_status)
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('terms update', error);
  if (!data) throw new HttpError(409, 'INVALID_STATE', 'The campaign changed state; reload and try again.');
  await audit(admin, { campaignId: id, type: 'campaign.terms_updated', actorId: userId, metadata: { ...body } });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow), terms: body });
});
