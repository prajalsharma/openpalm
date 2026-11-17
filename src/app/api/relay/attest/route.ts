// POST /api/relay/attest — fee-sponsored submission of a reviewer attestation
// or organizer evidence commitment.
//   body { campaignId: hex32 (chain campaign id), tx: hex|base64 of the PROVEN, signed tx, encoding? }
//   → 202 { status: 'submitted', txHash, payloadSha256 }   (node accepted it; the indexer confirms later)
//   → 200 same body for a replay of an already-submitted payload (never paid twice)
//   → 422 { error.code: 'RELAY_REJECTED', details.reason } when the allow-list refuses it
//   → 503 RELAY_UNAVAILABLE when the platform wallet path is not configured
// Caller must be signed in as that campaign's organizer, one of its active
// reviewers, or an admin: the platform pays DUST, so the relay is not open.
import { requireAdminClient, requireUser } from '@/server/auth';
import { getCampaignAccess } from '@/server/access';
import { audit } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { expectedNetwork } from '@/lib/offer-indexer/codec';
import { clientKey, enforceRateLimit, relayLimiter } from '@/server/rate-limit';
import { checkRelayTransaction, decodeRelayPayload, getRelaySubmitter } from '@/server/relay';
import { relayAttestSchema } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const MAX_BODY = 1_600_000;

export const POST = route(async (req: Request) => {
  const { userId, profile } = await requireUser();
  enforceRateLimit(relayLimiter, clientKey(req, userId));
  const body = await parseJsonBody(req, relayAttestSchema, MAX_BODY);
  const admin = requireAdminClient();

  const { data: c, error: cErr } = await admin
    .from('campaigns')
    .select('id,organizer_id,app_status,registry_address')
    .eq('chain_campaign_id', body.campaignId)
    .maybeSingle();
  if (cErr) dbError('campaign read', cErr);
  if (!c) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  const access = await getCampaignAccess(admin, { id: c.id as string, organizer_id: c.organizer_id as string }, userId, profile.role);
  if (!access.isAdmin && !access.isOrganizer && !access.isReviewer) throw new HttpError(403, 'FORBIDDEN', 'Only this campaign’s organizer, reviewers or an admin can use the relay.');
  const registry = c.registry_address as string | null;
  if (!registry) throw new HttpError(409, 'INVALID_STATE', 'This campaign is not registered on the OpenPalm registry.');

  const bytes = decodeRelayPayload(body.tx, body.encoding);
  if (!bytes) throw new HttpError(400, 'VALIDATION_ERROR', `tx is not valid ${body.encoding}.`);
  const check = checkRelayTransaction(bytes, { registryAddress: registry, network: expectedNetwork() });

  if (!check.ok) {
    await audit(admin, { campaignId: c.id as string, type: 'relay.rejected', actorId: userId, metadata: { code: check.code } });
    throw new HttpError(422, 'RELAY_REJECTED', check.message, { reason: check.code });
  }

  // Replay protection: one row per payload hash; only a 'submitted' row is final.
  const { data: prior, error: pErr } = await admin
    .from('relay_submissions')
    .select('id,status,tx_hash')
    .eq('payload_sha256', check.payloadSha256)
    .maybeSingle();
  if (pErr) dbError('relay read', pErr);
  if (prior?.status === 'submitted') {
    return jsonResponse({ status: 'submitted', txHash: prior.tx_hash, payloadSha256: check.payloadSha256, replay: true }, 200);
  }
  let rowId = prior?.id as string | undefined;
  if (!rowId) {
    const { data: ins, error: iErr } = await admin
      .from('relay_submissions')
      .insert({
        campaign_id: c.id,
        payload_sha256: check.payloadSha256,
        entry_points: check.entryPoints,
        size_bytes: check.sizeBytes,
        status: 'accepted',
        requested_by: userId,
      })
      .select('id')
      .single();
    if (iErr) {
      if (iErr.code === '23505') throw new HttpError(409, 'CONFLICT', 'This transaction is already being relayed.');
      dbError('relay insert', iErr);
    }
    rowId = (ins as { id: string }).id;
  } else {
    // A previous attempt failed: claim it again (compare-and-set on status).
    const { data: claimed, error: uErr } = await admin
      .from('relay_submissions')
      .update({ status: 'accepted', error: null })
      .eq('id', rowId)
      .in('status', ['failed', 'rejected'])
      .select('id');
    if (uErr) dbError('relay claim', uErr);
    if (!claimed?.length) throw new HttpError(409, 'CONFLICT', 'This transaction is already being relayed.');
  }

  const submitter = await getRelaySubmitter();
  if (!submitter) {
    await admin.from('relay_submissions').update({ status: 'failed', error: 'relay submitter not configured' }).eq('id', rowId);
    throw new HttpError(503, 'RELAY_UNAVAILABLE', 'The attestation relay is not available on this server yet.');
  }
  try {
    const r = await submitter.submitSponsored(bytes);
    const txHash = r.txHash.toLowerCase().replace(/^0x/, '');
    await admin.from('relay_submissions').update({ status: 'submitted', tx_hash: txHash }).eq('id', rowId);
    await audit(admin, {
      campaignId: c.id as string,
      type: 'relay.submitted',
      actorId: userId,
      txHash,
      metadata: { entryPoints: check.entryPoints, payloadSha256: check.payloadSha256, blockHeight: r.blockHeight },
    });
    return jsonResponse({ status: 'submitted', txHash, payloadSha256: check.payloadSha256, entryPoints: check.entryPoints }, 202);
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 500) : 'submit failed';
    await admin.from('relay_submissions').update({ status: 'failed', error: msg }).eq('id', rowId);
    await audit(admin, { campaignId: c.id as string, type: 'relay.failed', actorId: userId, metadata: { payloadSha256: check.payloadSha256 } });
    throw new HttpError(502, 'RELAY_FAILED', 'The network did not accept the transaction.', { reason: msg.slice(0, 200) });
  }
});
