// GET /api/campaigns/[id]/register-params — admin: the exact OpenPalmRegistry
// registerCampaign arguments (bigints as decimal strings) + the registry address.
import { requireAdminClient, requireUser } from '@/server/auth';
import { loadCampaignRow, requireStatus } from '@/server/campaigns';
import { requireTokenColor } from '@/server/chain-config';
import { dbError, jsonResponse, parseParam, route } from '@/server/http';
import { buildRegisterParams, configuredRegistryAddress, serializeRegisterParams } from '@/server/registry';
import { uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  await requireUser(['admin']);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  requireStatus(row, ['ready_to_deploy'], 'prepare registration');
  const params = await buildRegisterParams(admin, row, await requireTokenColor());
  if (row.metadata_hash !== params.metaCommitment) {
    const { error } = await admin.from('campaigns').update({ metadata_hash: params.metaCommitment }).eq('id', id);
    if (error) dbError('metadata hash update', error);
  }
  return jsonResponse({ registryAddress: configuredRegistryAddress(), params: serializeRegisterParams(params) });
});
