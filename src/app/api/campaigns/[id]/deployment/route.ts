// POST /api/campaigns/[id]/deployment — admin reports { contractAddress, txHash }.
// The campaign becomes `live` ONLY if the contract read from the indexer matches
// campaignId, metadataCommitment, fundingTarget, deadline, allocations and all role keys.
import { CAMPAIGN_COLUMNS } from '@/lib/database/columns';
import { toCampaign } from '@/lib/database/mappers';
import type { CampaignRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, buildDeployParams, loadActiveReviewers, loadCampaignRow, loadMilestoneRows, requireStatus } from '@/server/campaigns';
import { compareDeployment, readOnChainStateOrThrow } from '@/server/chain';
import { requireTokenColor, reviewDeadlineFor } from '@/server/chain-config';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { lookupTransaction } from '@/server/indexer/client';
import { factsFromTransaction, writeChainFacts } from '@/server/indexer/sync';
import { deploymentSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId } = await requireUser(['admin']);
  const body = await parseJsonBody(req, deploymentSchema);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  requireStatus(row, ['ready_to_deploy'], 'record a deployment');

  const { data: taken, error: tErr } = await admin.from('campaigns').select('id').eq('contract_address', body.contractAddress).maybeSingle();
  if (tErr) dbError('address check', tErr);
  if (taken && taken.id !== id) throw new HttpError(409, 'CONFLICT', 'That contract is already linked to another campaign.');

  const [ms, rv] = await Promise.all([loadMilestoneRows(admin, id), loadActiveReviewers(admin, id)]);
  const reviewDeadline = row.review_deadline ?? reviewDeadlineFor(row.deadline);
  const expected = buildDeployParams(row, ms, rv, { tokenColor: await requireTokenColor(), reviewDeadline });

  // Authoritative check: read the deployed contract's public state.
  const state = await readOnChainStateOrThrow(body.contractAddress);
  const mismatches = compareDeployment(expected, state);
  if (state.address && state.address.toLowerCase() !== body.contractAddress) {
    mismatches.push({ field: 'address', expected: body.contractAddress, actual: state.address });
  }
  if (state.network !== row.network) mismatches.push({ field: 'network', expected: row.network, actual: state.network });
  if (mismatches.length) {
    throw new HttpError(409, 'CHAIN_MISMATCH', 'The deployed contract does not match this campaign.', { mismatches });
  }

  // Deploy tx: finalized only if the indexer shows it deploying this address.
  const lookup = await lookupTransaction(body.txHash, { timeoutMs: 6000 });
  let deployBlock: number | null = null;
  if (lookup.ok && lookup.value) {
    const facts = factsFromTransaction(lookup.value, body.contractAddress).filter((f) => f.circuit === 'deploy');
    if (facts.length === 0) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That transaction did not deploy this contract.');
    }
    await writeChainFacts(admin, id, facts);
    deployBlock = lookup.value.blockHeight;
  }

  const now = new Date().toISOString();
  const { data, error } = await admin
    .from('campaigns')
    .update({
      app_status: 'live',
      contract_address: body.contractAddress,
      deploy_tx_hash: body.txHash,
      metadata_hash: expected.metadataCommitment,
      token_color: expected.tokenColor,
      review_deadline: reviewDeadline,
      live_at: now,
    })
    .eq('id', id)
    .eq('app_status', 'ready_to_deploy')
    .select(CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) dbError('campaign go-live', error);
  if (!data) throw new HttpError(409, 'INVALID_STATE', 'The campaign changed state; reload and try again.');

  if (deployBlock === null) {
    // Indexer has not shown the tx yet (or is unreachable): keep a pending report; the job finalizes it.
    await admin
      .from('transactions')
      .upsert(
        { campaign_id: id, tx_hash: body.txHash, circuit_name: 'deploy', operation: 'Contract deployed', reported_by: userId },
        { onConflict: 'tx_hash,circuit_name', ignoreDuplicates: true },
      );
  }
  await admin.from('indexer_cursors').upsert(
    { campaign_id: id, contract_address: body.contractAddress, last_block_height: deployBlock ?? state.observedAtBlock ?? 0 },
    { onConflict: 'campaign_id', ignoreDuplicates: true },
  );
  await audit(admin, {
    campaignId: id,
    type: 'campaign.live',
    actorId: userId,
    txHash: body.txHash,
    metadata: { contractAddress: body.contractAddress, verifiedAtBlock: state.observedAtBlock },
  });
  return jsonResponse({ campaign: toCampaign(data as unknown as CampaignRow) });
});
