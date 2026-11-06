// POST /api/evidence/[id]/committed — organizer reports the submitMilestoneEvidence tx.
// Marked committed_on_chain only if the contract's evidenceHash[position] equals the
// record's sha256 (read from the indexer). Earlier committed evidence for the same
// milestone becomes superseded.
import { EVIDENCE_COLUMNS, EVIDENCE_COLUMNS_WITH_PATH } from '@/lib/database/columns';
import { toEvidenceRecord } from '@/lib/database/mappers';
import type { EvidenceRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow } from '@/server/campaigns';
import { readOnChainStateOrThrow } from '@/server/chain';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { lookupTransaction } from '@/server/indexer/client';
import { factsFromTransaction, writeChainFacts } from '@/server/indexer/sync';
import { evidenceCommittedSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Evidence');
  const { userId } = await requireUser();
  const body = await parseJsonBody(req, evidenceCommittedSchema);
  const admin = requireAdminClient();

  const { data: ev, error } = await admin.from('evidence').select(EVIDENCE_COLUMNS_WITH_PATH).eq('id', id).maybeSingle();
  if (error) dbError('evidence read', error);
  if (!ev) throw new HttpError(404, 'NOT_FOUND', 'Evidence not found.');
  const row = ev as unknown as EvidenceRow;
  const campaign = await loadCampaignRow(admin, row.campaign_id);
  if (campaign.organizer_id !== userId) throw new HttpError(404, 'NOT_FOUND', 'Evidence not found.');
  if (!campaign.contract_address) throw new HttpError(409, 'INVALID_STATE', 'This campaign has no deployed contract.');

  if (row.submission_status === 'committed_on_chain' && row.commit_tx_hash === body.txHash) {
    return jsonResponse({ evidence: toEvidenceRecord(row) });
  }
  if (row.submission_status !== 'uploaded') {
    throw new HttpError(409, 'INVALID_STATE', `This evidence is already ${row.submission_status.replace(/_/g, ' ')}.`);
  }

  const state = await readOnChainStateOrThrow(campaign.contract_address);
  const onChain = state.milestones[row.position]?.evidenceHash?.toLowerCase() ?? null;
  if (onChain !== row.sha256) {
    throw new HttpError(409, 'CHAIN_MISMATCH', 'The contract does not hold this file’s hash for that milestone yet.', {
      expected: row.sha256,
      actual: onChain,
    });
  }

  // Record the tx: finalized only with indexer evidence, else pending for the job.
  const lookup = await lookupTransaction(body.txHash, { timeoutMs: 6000 });
  if (lookup.ok && lookup.value) {
    const facts = factsFromTransaction(lookup.value, campaign.contract_address);
    if (!facts.some((f) => f.circuit === 'submitMilestoneEvidence')) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That transaction did not submit evidence to this campaign.');
    }
    await writeChainFacts(admin, campaign.id, facts);
    await admin
      .from('transactions')
      .update({ milestone_position: row.position })
      .eq('tx_hash', body.txHash)
      .eq('circuit_name', 'submitMilestoneEvidence')
      .is('milestone_position', null);
  } else {
    await admin.from('transactions').upsert(
      {
        campaign_id: campaign.id,
        tx_hash: body.txHash,
        circuit_name: 'submitMilestoneEvidence',
        operation: 'Evidence committed',
        milestone_position: row.position,
        reported_by: userId,
      },
      { onConflict: 'tx_hash,circuit_name', ignoreDuplicates: true },
    );
  }

  const { error: supErr } = await admin
    .from('evidence')
    .update({ submission_status: 'superseded' })
    .eq('campaign_id', campaign.id)
    .eq('position', row.position)
    .eq('submission_status', 'committed_on_chain')
    .neq('id', id);
  if (supErr) dbError('supersede evidence', supErr);
  const { data: updated, error: upErr } = await admin
    .from('evidence')
    .update({ submission_status: 'committed_on_chain', commit_tx_hash: body.txHash })
    .eq('id', id)
    .select(EVIDENCE_COLUMNS)
    .single();
  if (upErr || !updated) dbError('evidence commit', upErr);
  await audit(admin, {
    campaignId: campaign.id,
    type: 'evidence.committed',
    actorId: userId,
    txHash: body.txHash,
    metadata: { position: row.position, sha256: row.sha256 },
  });
  return jsonResponse({ evidence: toEvidenceRecord(updated as unknown as EvidenceRow) });
});
