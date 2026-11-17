// Offer liveness monitor. One pass:
//   1. For every RECEIVED / ROOT_PENDING / LIVE / SETTLEMENT_PENDING offer,
//      re-check input nullifiers (spent_nullifiers mirror), cited roots
//      (known_roots + root window), expiry (root last-seen + window, intent
//      ttl, campaign deadline) and open-batch membership, then transition via
//      the state machine with a reason.
//   2. Writes are compare-and-set on the current status, so two monitors (or
//      a monitor and a restart) never double-apply; an unchanged decision only
//      touches last_verified_at. Audit events are deduped by
//      (campaign_id, event_type, tx_hash) for chain-evidenced moves and only
//      emitted by the call that actually changed the row.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Hex } from '@/lib/chain/types';
import type { OfferStatus } from '@/types/offers';
import type { LivenessSource } from './liveness';
import { decide, type OfferEvidence } from './state-machine';
import type { OfferInputRow, OfferRow, OfferStore } from './store';
import { termsFromRow, validateOfferAgainstTerms, type CampaignTermsRow } from './terms';

export interface EvaluationContext {
  store: OfferStore;
  live: LivenessSource;
  now: number;
  /** Offer ids referenced by PLANNED/PROVING/SUBMITTED batches (computed once per pass). */
  openBatchOfferIds?: Set<Hex>;
  /** offerId → tx hash of the SUBMITTED/CONFIRMED batch that includes it. A spend by THAT tx is settlement, not consumption. */
  settlementTxByOffer?: Map<Hex, Hex>;
  /** Campaign rows by id (computed once per pass). */
  campaigns?: Map<string, CampaignTermsRow>;
  /** Called after a status change made by this call. */
  onChange?: (offer: OfferRow, from: OfferStatus, to: OfferStatus, reason: string, evidenceTx: Hex | null) => Promise<void>;
}

export interface EvaluationResult {
  offerId: Hex;
  from: OfferStatus;
  status: OfferStatus;
  reason: string;
  changed: boolean;
}

/** Earliest real limit: root last-seen + window, intent ttl, campaign deadline. null if none known. */
export function deriveExpiry(parts: { rootLastSeenMs: (number | null)[]; rootWindowS: number; intentTtl: string | null; deadlineS: number | null }): number | null {
  const c: number[] = [];
  const seen = parts.rootLastSeenMs.filter((x): x is number => x !== null);
  // Offer dies when ANY cited root leaves the window → earliest last-seen.
  if (seen.length && seen.length === parts.rootLastSeenMs.length) c.push(Math.min(...seen) + parts.rootWindowS * 1000);
  if (parts.intentTtl) {
    const t = Date.parse(parts.intentTtl);
    if (Number.isFinite(t)) c.push(t);
  }
  if (parts.deadlineS) c.push(parts.deadlineS * 1000);
  return c.length ? Math.min(...c) : null;
}

/**
 * Evaluate one offer against current evidence and apply the decision.
 * `structural` overrides the stored structural facts (used by ingest on the
 * first pass); otherwise they are rebuilt from the stored row + campaign.
 */
export async function evaluateOffer(
  offer: OfferRow,
  inputs: OfferInputRow[],
  ctx: EvaluationContext,
  structural: Partial<OfferEvidence> = {},
  reasonOverride: string | null = null,
): Promise<EvaluationResult> {
  const { store, live, now } = ctx;
  const nullifiers = inputs.map((i) => i.nullifier);

  // Campaign + terms (association is fixed at ingest; terms re-checked for deadline/status).
  let campaign: CampaignTermsRow | null = null;
  if (offer.campaign_id) campaign = ctx.campaigns?.get(offer.campaign_id) ?? (await store.campaignTerms(offer.campaign_id));
  let campaignMatched = Boolean(campaign);
  let termsValid = false;
  let termsReason: string | null = null;
  if (campaign) {
    const terms = termsFromRow(campaign);
    if (!terms) {
      campaignMatched = false;
      termsReason = 'campaign_not_registered';
    } else {
      const check = validateOfferAgainstTerms(
        {
          gives: offer.gives.map((l) => ({ ...l, amount: BigInt(l.amount) })),
          wants: offer.wants.map((l) => ({ ...l, amount: BigInt(l.amount) })),
          network: offer.network as 'undeployed',
          intentTtl: null, // expiry handled below
        },
        terms,
        { campaignAppStatus: campaign.app_status, now: 0 },
      );
      termsValid = check.ok;
      if (!check.ok) termsReason = `${check.reason}: ${check.detail}`;
    }
  }

  // Chain liveness.
  const nchk = await live.checkNullifiers(nullifiers);
  let spentBy: { nullifier: Hex; txHash: Hex | null } | null = null;
  for (const n of nullifiers) {
    const r = nchk.get(n);
    if (r?.spent) {
      spentBy = { nullifier: n, txHash: r.txHash ?? null };
      break;
    }
  }
  const nullifiersKnown = nullifiers.every((n) => nchk.get(n)?.known);
  const ownSettleTx = ctx.settlementTxByOffer?.get(offer.offer_id) ?? null;
  if (spentBy && ownSettleTx && spentBy.txHash === ownSettleTx) {
    // Spent by its own settlement batch: settlement reconciliation decides SETTLED; never CONSUMED here.
    const patch = { status_reason: 'awaiting_settlement_confirmation', last_verified_at: new Date(now).toISOString() };
    await store.transition(offer.offer_id, offer.status, offer.status, patch);
    return { offerId: offer.offer_id, from: offer.status, status: offer.status, reason: patch.status_reason, changed: false };
  }

  // Shielded inputs cite a root; transients (coin created + spent in the same tx) do not.
  // A pledge must spend at least one real coin, so at least one cited root is required.
  const roots = [...new Set(inputs.filter((i) => i.input_type === 'SHIELDED' && i.root_hex).map((i) => i.root_hex!))];
  const rootLastSeen = await Promise.all(roots.map((r) => live.rootLastSeen(r)));
  const window = live.rootWindow().seconds;
  let rootsKnown: boolean | null;
  if (!nullifiersKnown) rootsKnown = null; // chain mirror not synced yet: fail closed (never LIVE)
  else if (roots.length === 0) rootsKnown = false;
  else rootsKnown = rootLastSeen.every((t) => t !== null && t + window * 1000 > now);

  const deadlineS = campaign ? Math.floor(Date.parse(campaign.deadline) / 1000) : null;
  const expiresAt = deriveExpiry({ rootLastSeenMs: rootLastSeen, rootWindowS: window, intentTtl: offer.intent_ttl, deadlineS });
  // Only roots that WERE seen and have aged out count as expiry (unseen = ROOT_PENDING, not EXPIRED).
  const rootAged = rootLastSeen.some((t) => t !== null && t + window * 1000 <= now);
  const expired = rootAged || (offer.intent_ttl ? Date.parse(offer.intent_ttl) <= now : false) || (deadlineS !== null && deadlineS * 1000 <= now);

  const ev: OfferEvidence = {
    decodeOk: true,
    twoSided: offer.gives.length > 0 && offer.wants.length > 0 && inputs.length > 0,
    proofPresent: offer.proof_present,
    campaignMatched,
    termsValid,
    rootsKnown,
    anySpent: spentBy !== null,
    expired,
    settledConfirmed: false, // SETTLED is set only by settlement reconciliation with a confirmed tx
    inOpenBatch: ctx.openBatchOfferIds?.has(offer.offer_id) ?? false,
    ...structural,
  };

  const d = decide(offer.status, ev);
  let reason = d.reason;
  if (d.status === 'REJECTED' && reasonOverride) reason = reasonOverride;
  else if (d.status === 'REJECTED' && termsReason && (reason === 'terms_mismatch' || reason === 'no_registered_campaign_for_wanted_token')) reason = termsReason;
  else if (d.status === 'CONSUMED' && spentBy) reason = `input_nullifier_spent:${spentBy.nullifier}`;

  const head = await live.mirrorHeight().catch(() => null);
  const checkedAt = new Date(now).toISOString();
  const patch: Partial<OfferRow> & { status_reason: string } = {
    status_reason: reason.slice(0, 400),
    expires_at: expiresAt !== null ? new Date(expiresAt).toISOString() : null,
    checked_at_block: head,
    last_verified_at: checkedAt,
  };
  let changed = false;
  if (d.status !== offer.status) changed = await store.transition(offer.offer_id, offer.status, d.status, patch);
  else await store.transition(offer.offer_id, offer.status, offer.status, patch);

  // Input bookkeeping (idempotent).
  for (const i of inputs) {
    const r = nchk.get(i.nullifier);
    if (!r?.known) continue;
    const next = r.spent ? 'spent' : 'unspent';
    if (i.liveness_status !== next || (r.spent && i.spent_tx_hash !== (r.txHash ?? null))) {
      // DB requires spent rows to carry the spending tx; a spend without a known tx stays 'unknown'.
      await store.markInput(i.offer_id, i.nullifier, {
        liveness_status: r.spent && !r.txHash ? 'unknown' : next,
        spent_tx_hash: r.spent ? (r.txHash ?? null) : null,
        checked_at_block: head,
        checked_at: checkedAt,
      });
    }
  }

  if (changed && ctx.onChange) await ctx.onChange(offer, offer.status, d.status, reason, spentBy?.txHash ?? null);
  return { offerId: offer.offer_id, from: offer.status, status: changed ? d.status : offer.status, reason, changed };
}

export interface MonitorResult {
  checked: number;
  changed: number;
  byStatus: Partial<Record<OfferStatus, number>>;
  errors: number;
}

export const MONITOR_INPUT_STATUSES: readonly OfferStatus[] = ['RECEIVED', 'DECODING', 'VERIFYING', 'ROOT_PENDING', 'LIVE', 'SETTLEMENT_PENDING'];

/** One monitor pass over every non-terminal offer. Restart-safe and idempotent. */
export async function runMonitorPass(
  store: OfferStore,
  live: LivenessSource,
  opts: { now?: number; limit?: number; audit?: (ev: AuditInput) => Promise<void> } = {},
): Promise<MonitorResult> {
  const now = opts.now ?? Date.now();
  const offers = await store.listByStatuses(MONITOR_INPUT_STATUSES, opts.limit ?? 1000);
  const res: MonitorResult = { checked: 0, changed: 0, byStatus: {}, errors: 0 };
  if (offers.length === 0) return res;
  const [inputs, open, campaigns] = await Promise.all([
    store.inputsFor(offers.map((o) => o.offer_id)),
    store.openBatches(),
    store.registeredCampaigns(),
  ]);
  const byOffer = new Map<Hex, OfferInputRow[]>();
  for (const i of inputs) (byOffer.get(i.offer_id) ?? byOffer.set(i.offer_id, []).get(i.offer_id)!).push(i);
  const openIds = new Set<Hex>(open.flatMap((b) => b.offer_ids));
  const settlementTxByOffer = new Map<Hex, Hex>();
  for (const b of open) if (b.tx_hash) for (const id of b.offer_ids) settlementTxByOffer.set(id, b.tx_hash);
  const ctx: EvaluationContext = {
    store,
    live,
    now,
    openBatchOfferIds: openIds,
    settlementTxByOffer,
    campaigns: new Map(campaigns.map((c) => [c.id, c])),
    onChange: async (offer, from, to, reason, tx) => {
      if (!opts.audit) return;
      await opts.audit({
        campaignId: offer.campaign_id,
        type: `offer.${to.toLowerCase()}`,
        txHash: tx,
        metadata: { offerId: offer.offer_id, from, reason: reason.slice(0, 200), source: 'monitor' },
      });
    },
  };
  for (const o of offers) {
    res.checked++;
    try {
      const r = await evaluateOffer(o, byOffer.get(o.offer_id) ?? [], ctx);
      if (r.changed) {
        res.changed++;
        res.byStatus[r.status] = (res.byStatus[r.status] ?? 0) + 1;
      }
    } catch (e) {
      res.errors++;
      console.error('[monitor] evaluate failed', o.offer_id.slice(0, 12), e instanceof Error ? e.message.slice(0, 200) : 'error');
    }
  }
  return res;
}

export interface AuditInput {
  campaignId: string | null;
  type: string;
  txHash: Hex | null;
  metadata: Record<string, unknown>;
}

/** Audit writer for the service-role client: chain-evidenced events dedupe on (campaign, type, tx). */
export function auditWriter(admin: SupabaseClient) {
  return async (ev: AuditInput) => {
    const row = { campaign_id: ev.campaignId, event_type: ev.type, tx_hash: ev.txHash, metadata: ev.metadata };
    const q = ev.txHash
      ? admin.from('audit_events').upsert(row, { onConflict: 'campaign_id,event_type,tx_hash', ignoreDuplicates: true })
      : admin.from('audit_events').insert(row);
    const { error } = await q;
    if (error) console.error('[monitor] audit insert failed', ev.type, error.code ?? '');
  };
}
