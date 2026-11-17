// POST /api/campaigns/[id]/registration — admin reports { registryAddress, txHash }
// after running registerCampaign. The campaign becomes `live` ONLY when the
// registry reader returns terms equal to the expected registerCampaign args
// (and, when the indexer already has the tx, the tx is a successful
// registerCampaign call on that registry).
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { getRegistryReader } from '@/lib/offer-indexer/seams';
import { txCallsRegistry } from '@/lib/offer-indexer/settlement';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow, requireStatus } from '@/server/campaigns';
import { requireTokenColor } from '@/server/chain-config';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { lookupTransaction } from '@/server/indexer/client';
import { buildRegisterParams, compareRegistration, configuredRegistryAddress } from '@/server/registry';
import { registrationSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId } = await requireUser(['admin']);
  const body = await parseJsonBody(req, registrationSchema, 4096);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  requireStatus(row, ['ready_to_deploy'], 'record a registration');
  const configured = configuredRegistryAddress();
  if (configured && configured !== body.registryAddress) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'That is not this deployment’s OpenPalm registry.');
  }
  const reader = await getRegistryReader();
  if (!reader) throw new HttpError(503, 'SEAM_UNAVAILABLE', 'The registry reader is not available on this server yet.');

  const expected = await buildRegisterParams(admin, row, await requireTokenColor());
  const read = await reader.readCampaignTerms(body.registryAddress, row.chain_campaign_id);
  if (!read.ok) {
    if (read.error.code === 'NOT_FOUND') throw new HttpError(409, 'CHAIN_MISMATCH', 'The registry does not hold this campaign yet.');
    throw new HttpError(503, 'CHAIN_UNAVAILABLE', read.error.message || 'Could not read the registry.');
  }
  const chain = read.value as Parameters<typeof compareRegistration>[1];
  const mismatches = compareRegistration(expected, chain);
  if (chain.registryAddress && chain.registryAddress.toLowerCase() !== body.registryAddress) {
    mismatches.push({ field: 'registryAddress', expected: body.registryAddress, actual: chain.registryAddress });
  }
  if (chain.network !== row.network) mismatches.push({ field: 'network', expected: row.network, actual: chain.network });
  if (mismatches.length) throw new HttpError(409, 'CHAIN_MISMATCH', 'The registered terms do not match this campaign.', { mismatches });

  // The tx: if the indexer already has it, it must be a successful registerCampaign on this registry.
  const lookup = await lookupTransaction(body.txHash, { timeoutMs: 6000 });
  let txVerified = false;
  if (lookup.ok && lookup.value) {
    if (!txCallsRegistry(lookup.value, body.registryAddress, 'registerCampaign')) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That transaction did not register a campaign on this registry.');
    }
    txVerified = true;
  }

  const now = new Date().toISOString();
  const { data, error } = await admin
    .from('campaigns')
    .update({
      app_status: 'live',
      registry_address: body.registryAddress,
      campaign_registered_tx: body.txHash,
      registered_at: now,
      funding_color: chain.fundingColor,
      allocation_color: chain.allocation.color,
      allocation_symbol: chain.allocation.symbol && /^[A-Z0-9-]{2,16}$/.test(chain.allocation.symbol) ? chain.allocation.symbol : undefined,
      metadata_hash: expected.metaCommitment,
      live_at: now,
    })
    .eq('id', id)
    .eq('app_status', 'ready_to_deploy')
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('campaign go-live', error);
  if (!data) throw new HttpError(409, 'INVALID_STATE', 'The campaign changed state; reload and try again.');
  await audit(admin, {
    campaignId: id,
    type: 'campaign.registered',
    actorId: userId,
    txHash: body.txHash,
    metadata: { registryAddress: body.registryAddress, allocationColor: chain.allocation.color, txVerifiedOnIndexer: txVerified },
  });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow), allocationColor: chain.allocation.color, txVerifiedOnIndexer: txVerified });
});
