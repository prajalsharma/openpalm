// POST /api/campaigns/[id]/settle — organizer or admin.
//   body { offerIds?, maxOffersPerTx = 8, execute = true }
//   → { batches: SettlementBatch[], planned: n, executed: n, idempotent }
//
// 1. If the campaign already has open batches (PLANNED/PROVING/SUBMITTED), no
//    new plan is made: the open batches are returned (idempotent replay).
// 2. Otherwise LIVE offers are handed to Agent 2's planBatches; batches are
//    persisted with fresh numbers and their offers move to SETTLEMENT_PENDING.
// 3. Each PLANNED batch is claimed with a compare-and-set PLANNED → PROVING;
//    only the claimer calls executeBatch, so a batch is never submitted twice.
// 4. Offers become SETTLED only when the indexer shows the batch tx calling
//    registry.settle successfully (here, or later in scripts/indexer).
import type { Hex } from '@/lib/chain/types';
import { decodeOffer } from '@/lib/midnight/offers/codec';
import { offerService } from '@/lib/offer-indexer';
import { getSettlementEngine } from '@/lib/offer-indexer/seams';
import { applyEngineResult, batchToApi, OPEN_BATCH_STATUSES, persistPlannedBatches } from '@/lib/offer-indexer/settlement';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow } from '@/server/campaigns';
import { HttpError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { enforceRateLimit, settleLimiter } from '@/server/rate-limit';
import { loadTermsRow } from '@/server/registry';
import { settleRequestSchema, uuid } from '@/server/schemas';
import type { DecodedOffer, SettlementBatch } from '@/types/offers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId, profile } = await requireUser();
  enforceRateLimit(settleLimiter, `u:${userId}`);
  const body = await parseJsonBody(req, settleRequestSchema, 64 * 1024);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  if (row.organizer_id !== userId && profile.role !== 'admin') throw new HttpError(403, 'FORBIDDEN', 'Only the organizer or an admin can settle.');
  if (row.app_status !== 'live') throw new HttpError(409, 'INVALID_STATE', `Cannot settle while the campaign is ${row.app_status.replace(/_/g, ' ')}.`);
  const terms = await loadTermsRow(admin, id);
  if (!terms.registry_address) throw new HttpError(409, 'INVALID_STATE', 'This campaign is not registered on the OpenPalm registry.');
  const registry = terms.registry_address;

  const { store, live } = offerService(admin);
  const network = row.network as DecodedOffer['network'];
  const existing = await store.batchesFor(id);
  let open = existing.filter((b) => OPEN_BATCH_STATUSES.includes(b.status));
  let planned = 0;
  const idempotent = open.length > 0;

  const engine = await getSettlementEngine();
  if (!idempotent) {
    if (!engine) throw new HttpError(503, 'SEAM_UNAVAILABLE', 'The settlement engine is not available on this server yet.');
    const liveOffers = (await store.offersForCampaign(id, ['LIVE'])).filter((o) => !body.offerIds || body.offerIds.includes(o.offer_id));
    if (liveOffers.length === 0) throw new HttpError(409, 'NOTHING_TO_SETTLE', 'There are no live pledges to settle.');
    const decoded: DecodedOffer[] = [];
    for (const o of liveOffers) {
      const bytes = await store.getOfferBytes(o.offer_id);
      if (!bytes) continue;
      try {
        decoded.push(decodeOffer(bytes, { network }));
      } catch {
        // Stored bytes no longer decode (format change): skip; the monitor will not keep it LIVE either.
      }
    }
    const plan = await engine.planBatches(
      { campaignId: row.chain_campaign_id, requestedBy: userId, offerIds: decoded.map((d) => d.offerId), maxOffersPerTx: body.maxOffersPerTx },
      decoded,
      live,
    );
    const rows = await persistPlannedBatches(store, id, plan, userId);
    planned = rows.length;
    open = rows;
    if (rows.length) await audit(admin, { campaignId: id, type: 'settlement.planned', actorId: userId, metadata: { batches: rows.map((r) => r.batch_number) } });
  }

  let executed = 0;
  const canExecute = Boolean(engine) && engine!.canExecute !== false;
  if (body.execute && engine && canExecute) {
    for (const b of open.filter((x) => x.status === 'PLANNED')) {
      // Claim: only one request executes a batch.
      if (!(await store.updateBatch(b.id, 'PLANNED', { status: 'PROVING' }))) continue;
      const claimed = { ...b, status: 'PROVING' as const };
      let result: SettlementBatch;
      try {
        // The stored batch is keyed by the database id; the registry's settle circuit takes the on-chain campaign id.
        result = await engine.executeBatch({ ...batchToApi(claimed, row.network, registry), campaignId: row.chain_campaign_id });
      } catch (e) {
        result = { ...batchToApi(claimed, row.network, registry), status: 'FAILED', tx: null, error: e instanceof Error ? e.message.slice(0, 500) : 'execution failed' };
      }
      const after = await applyEngineResult(store, claimed, result, registry);
      executed++;
      await audit(admin, {
        campaignId: id,
        type: `settlement.${after.status.toLowerCase()}`,
        actorId: userId,
        txHash: after.tx_hash,
        metadata: { batch: after.batch_number, offers: after.offer_ids.length, error: after.error ?? undefined },
      });
    }
  }

  const all = await store.batchesFor(id);
  const touched = new Set<Hex>(open.map((b) => b.id));
  const batches = all.filter((b) => touched.has(b.id)).map((b) => batchToApi(b, row.network, registry));
  return jsonResponse(
    { batches, planned, executed, idempotent, execution: !body.execute ? 'skipped' : canExecute ? 'ran' : 'unavailable' },
    idempotent ? 200 : planned ? 201 : 200,
  );
});
