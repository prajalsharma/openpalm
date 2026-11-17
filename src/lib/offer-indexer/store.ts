// Typed access to the offer tables (supabase/migrations/0004_offers.sql) over
// the service-role client. Every write is idempotent or a compare-and-set so
// the ingest pipeline and the monitor are restart-safe.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Hex } from '@/lib/chain/types';
import type { AssetKind, OfferStatus, SettlementBatchStatus } from '@/types/offers';
import { pathTo } from './state-machine';
import { CAMPAIGN_TERMS_COLUMNS, type CampaignTermsRow } from './terms';

export interface LegJson {
  token: Hex;
  amount: string;
  type: AssetKind;
}

export interface OfferRow {
  offer_id: Hex;
  campaign_id: string | null;
  canonical_tx_sha256: Hex;
  offer_bech32: string;
  network: string;
  gives: LegJson[];
  wants: LegJson[];
  size_bytes: number;
  namespace: string;
  da_ref: string | null;
  status: OfferStatus;
  status_reason: string | null;
  proof_present: boolean;
  root_hex: string | null;
  intent_ttl: string | null;
  first_seen_at: string;
  last_verified_at: string;
  checked_at_block: number | string | null;
  expires_at: string | null;
  settled_tx_hash: Hex | null;
  settlement_batch_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfferInputRow {
  offer_id: Hex;
  nullifier: Hex;
  input_type: AssetKind;
  root_hex: string | null;
  liveness_status: 'unknown' | 'unspent' | 'spent';
  spent_tx_hash: Hex | null;
  checked_at_block: number | string | null;
  checked_at: string | null;
}

export interface SettlementBatchRow {
  id: string;
  campaign_id: string;
  batch_number: number;
  offer_ids: Hex[];
  total_funding: string;
  total_allocation: string;
  status: SettlementBatchStatus;
  tx_hash: Hex | null;
  block_height: number | string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface SpentNullifierRow {
  nullifier: Hex;
  tx_hash: Hex | null;
  block_height: number | string | null;
  event_id: number | string | null;
  seen_at: string;
}

export interface KnownRootRow {
  root_hex: string;
  first_seen_block: number | string;
  last_seen_block: number | string;
  last_seen_at: string;
}

export const OFFER_COLUMNS =
  'offer_id,campaign_id,canonical_tx_sha256,offer_bech32,network,gives,wants,size_bytes,namespace,da_ref,status,status_reason,' +
  'proof_present,root_hex,intent_ttl,first_seen_at,last_verified_at,checked_at_block,expires_at,settled_tx_hash,settlement_batch_id,' +
  'created_at,updated_at';
export const OFFER_INPUT_COLUMNS = 'offer_id,nullifier,input_type,root_hex,liveness_status,spent_tx_hash,checked_at_block,checked_at';
export const BATCH_COLUMNS =
  'id,campaign_id,batch_number,offer_ids,total_funding,total_allocation,status,tx_hash,block_height,error,created_at,updated_at';

export class StoreError extends Error {
  constructor(
    readonly context: string,
    readonly code: string | undefined,
    message: string,
  ) {
    super(`${context}: ${code ?? ''} ${message}`.trim());
    this.name = 'StoreError';
  }
}

function must<T>(context: string, r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) throw new StoreError(context, r.error.code, (r.error.message ?? '').slice(0, 300));
  return r.data;
}

export interface OfferListFilter {
  campaignId?: string;
  status?: OfferStatus;
  statuses?: readonly OfferStatus[];
  cursor?: string | null;
  limit?: number;
}

export interface OfferPage {
  items: OfferRow[];
  nextCursor: string | null;
}

export function encodeCursor(row: Pick<OfferRow, 'first_seen_at' | 'offer_id'>): string {
  return Buffer.from(`${row.first_seen_at}|${row.offer_id}`, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): { firstSeenAt: string; offerId: Hex } | null {
  try {
    const [ts, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    if (!ts || !id || Number.isNaN(Date.parse(ts)) || !/^[0-9a-f]{64}$/.test(id)) return null;
    return { firstSeenAt: ts, offerId: id };
  } catch {
    return null;
  }
}

export class OfferStore {
  constructor(readonly admin: SupabaseClient) {}

  // ───────── offers ─────────

  async getOffer(offerId: Hex): Promise<OfferRow | null> {
    const r = await this.admin.from('offers').select(OFFER_COLUMNS).eq('offer_id', offerId).maybeSingle();
    return (must('offer read', r) as unknown as OfferRow | null) ?? null;
  }

  async getOfferBytes(offerId: Hex): Promise<Uint8Array | null> {
    const r = await this.admin.from('offers').select('raw_bytes').eq('offer_id', offerId).maybeSingle();
    const data = must('offer bytes read', r) as unknown as { raw_bytes: string | Uint8Array | null } | null;
    if (!data?.raw_bytes) return null;
    return decodeBytea(data.raw_bytes);
  }

  /** Insert a new offer + inputs. Returns false if the offer id already existed (idempotent). */
  async insertOffer(row: Omit<OfferRow, 'created_at' | 'updated_at'> & { raw_bytes: Uint8Array }, inputs: OfferInputRow[]): Promise<boolean> {
    const payload = { ...row, raw_bytes: encodeBytea(row.raw_bytes) };
    const r = await this.admin.from('offers').insert(payload).select('offer_id');
    if (r.error) {
      if (r.error.code === '23505') return false;
      throw new StoreError('offer insert', r.error.code, (r.error.message ?? '').slice(0, 300));
    }
    if (inputs.length) {
      must('offer inputs insert', await this.admin.from('offer_inputs').upsert(inputs, { onConflict: 'offer_id,nullifier', ignoreDuplicates: true }));
    }
    return true;
  }

  async listOffers(f: OfferListFilter = {}): Promise<OfferPage> {
    const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
    let q = this.admin.from('offers').select(OFFER_COLUMNS);
    if (f.campaignId) q = q.eq('campaign_id', f.campaignId);
    if (f.status) q = q.eq('status', f.status);
    if (f.statuses?.length) q = q.in('status', [...f.statuses]);
    if (f.cursor) {
      const c = decodeCursor(f.cursor);
      if (c) q = q.or(`first_seen_at.lt.${c.firstSeenAt},and(first_seen_at.eq.${c.firstSeenAt},offer_id.lt.${c.offerId})`);
    }
    const r = await q.order('first_seen_at', { ascending: false }).order('offer_id', { ascending: false }).limit(limit + 1);
    const rows = (must('offers list', r) ?? []) as unknown as OfferRow[];
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return { items, nextCursor: rows.length > limit && last ? encodeCursor(last) : null };
  }

  async listByStatuses(statuses: readonly OfferStatus[], limit = 500): Promise<OfferRow[]> {
    const r = await this.admin.from('offers').select(OFFER_COLUMNS).in('status', [...statuses]).order('first_seen_at', { ascending: true }).limit(limit);
    return (must('offers by status', r) ?? []) as unknown as OfferRow[];
  }

  async offersForCampaign(campaignId: string, statuses?: readonly OfferStatus[]): Promise<OfferRow[]> {
    let q = this.admin.from('offers').select(OFFER_COLUMNS).eq('campaign_id', campaignId);
    if (statuses?.length) q = q.in('status', [...statuses]);
    const r = await q.order('first_seen_at', { ascending: true }).limit(5000);
    return (must('campaign offers', r) ?? []) as unknown as OfferRow[];
  }

  async offersByIds(ids: readonly Hex[]): Promise<OfferRow[]> {
    if (ids.length === 0) return [];
    const r = await this.admin.from('offers').select(OFFER_COLUMNS).in('offer_id', [...ids]);
    return (must('offers by id', r) ?? []) as unknown as OfferRow[];
  }

  /**
   * Compare-and-set status change. Validates the move against the state
   * machine (direct edge or a collapsed pipeline path), then updates only if
   * the row is still in `from`. Returns true when this call made the change.
   */
  async transition(offerId: Hex, from: OfferStatus, to: OfferStatus, patch: Partial<OfferRow> & { status_reason: string }): Promise<boolean> {
    if (from === to) {
      const r = await this.admin
        .from('offers')
        .update({ ...patch, last_verified_at: patch.last_verified_at ?? new Date().toISOString() })
        .eq('offer_id', offerId)
        .eq('status', from)
        .select('offer_id');
      return ((must('offer touch', r) ?? []) as unknown[]).length > 0;
    }
    if (pathTo(from, to) === null) throw new StoreError('offer transition', 'ILLEGAL', `${from} → ${to}`);
    const r = await this.admin
      .from('offers')
      .update({ ...patch, status: to, last_verified_at: patch.last_verified_at ?? new Date().toISOString() })
      .eq('offer_id', offerId)
      .eq('status', from)
      .select('offer_id');
    return ((must('offer transition', r) ?? []) as unknown[]).length > 0;
  }

  // ───────── inputs ─────────

  async inputsFor(offerIds: readonly Hex[]): Promise<OfferInputRow[]> {
    if (offerIds.length === 0) return [];
    const r = await this.admin.from('offer_inputs').select(OFFER_INPUT_COLUMNS).in('offer_id', [...offerIds]);
    return (must('offer inputs', r) ?? []) as unknown as OfferInputRow[];
  }

  async inputsByNullifiers(nullifiers: readonly Hex[]): Promise<OfferInputRow[]> {
    if (nullifiers.length === 0) return [];
    const r = await this.admin.from('offer_inputs').select(OFFER_INPUT_COLUMNS).in('nullifier', [...nullifiers]);
    return (must('inputs by nullifier', r) ?? []) as unknown as OfferInputRow[];
  }

  async markInput(offerId: Hex, nullifier: Hex, patch: Partial<OfferInputRow>): Promise<void> {
    must('input update', await this.admin.from('offer_inputs').update(patch).eq('offer_id', offerId).eq('nullifier', nullifier));
  }

  // ───────── chain mirrors ─────────

  async spentNullifiers(nullifiers: readonly Hex[]): Promise<Map<Hex, SpentNullifierRow>> {
    const out = new Map<Hex, SpentNullifierRow>();
    if (nullifiers.length === 0) return out;
    const r = await this.admin.from('spent_nullifiers').select('nullifier,tx_hash,block_height,event_id,seen_at').in('nullifier', [...nullifiers]);
    for (const row of (must('spent nullifiers', r) ?? []) as unknown as SpentNullifierRow[]) out.set(row.nullifier, row);
    return out;
  }

  async insertSpentNullifiers(rows: Omit<SpentNullifierRow, 'seen_at'>[]): Promise<void> {
    if (rows.length === 0) return;
    must('spent nullifiers upsert', await this.admin.from('spent_nullifiers').upsert(rows, { onConflict: 'nullifier', ignoreDuplicates: true }));
  }

  async knownRoots(roots: readonly string[]): Promise<Map<string, KnownRootRow>> {
    const out = new Map<string, KnownRootRow>();
    if (roots.length === 0) return out;
    const r = await this.admin.from('known_roots').select('root_hex,first_seen_block,last_seen_block,last_seen_at').in('root_hex', [...roots]);
    for (const row of (must('known roots', r) ?? []) as unknown as KnownRootRow[]) out.set(row.root_hex, row);
    return out;
  }

  /** Upsert roots; last_seen_* always moves forward (max). */
  async upsertKnownRoots(rows: KnownRootRow[]): Promise<void> {
    if (rows.length === 0) return;
    const existing = await this.knownRoots(rows.map((r) => r.root_hex));
    const merged = rows.map((r) => {
      const e = existing.get(r.root_hex);
      if (!e) return r;
      const newer = Number(r.last_seen_block) >= Number(e.last_seen_block);
      return {
        root_hex: r.root_hex,
        first_seen_block: Math.min(Number(e.first_seen_block), Number(r.first_seen_block)),
        last_seen_block: newer ? r.last_seen_block : e.last_seen_block,
        last_seen_at: newer ? r.last_seen_at : e.last_seen_at,
      };
    });
    must('known roots upsert', await this.admin.from('known_roots').upsert(merged, { onConflict: 'root_hex' }));
  }

  async getCursor(name: string): Promise<{ position: number; detail: Record<string, unknown> } | null> {
    const r = await this.admin.from('offer_indexer_cursors').select('position,detail').eq('name', name).maybeSingle();
    const row = must('cursor read', r) as unknown as { position: number | string; detail: Record<string, unknown> } | null;
    return row ? { position: Number(row.position), detail: row.detail ?? {} } : null;
  }

  async setCursor(name: string, position: number, detail: Record<string, unknown> = {}): Promise<void> {
    must(
      'cursor write',
      await this.admin.from('offer_indexer_cursors').upsert({ name, position, detail, updated_at: new Date().toISOString() }, { onConflict: 'name' }),
    );
  }

  // ───────── campaigns ─────────

  /** Campaigns that are registered on the registry (have an allocation colour). */
  async registeredCampaigns(): Promise<CampaignTermsRow[]> {
    const r = await this.admin.from('campaigns').select(CAMPAIGN_TERMS_COLUMNS).not('allocation_color', 'is', null);
    return (must('registered campaigns', r) ?? []) as unknown as CampaignTermsRow[];
  }

  async campaignTerms(campaignId: string): Promise<CampaignTermsRow | null> {
    const r = await this.admin.from('campaigns').select(CAMPAIGN_TERMS_COLUMNS).eq('id', campaignId).maybeSingle();
    return (must('campaign terms', r) as unknown as CampaignTermsRow | null) ?? null;
  }

  // ───────── settlement batches ─────────

  async batchesFor(campaignId: string): Promise<SettlementBatchRow[]> {
    const r = await this.admin.from('settlement_batches').select(BATCH_COLUMNS).eq('campaign_id', campaignId).order('batch_number', { ascending: true });
    return (must('batches', r) ?? []) as unknown as SettlementBatchRow[];
  }

  async openBatches(): Promise<SettlementBatchRow[]> {
    const r = await this.admin.from('settlement_batches').select(BATCH_COLUMNS).in('status', ['PLANNED', 'PROVING', 'SUBMITTED']);
    return (must('open batches', r) ?? []) as unknown as SettlementBatchRow[];
  }

  async getBatch(id: string): Promise<SettlementBatchRow | null> {
    const r = await this.admin.from('settlement_batches').select(BATCH_COLUMNS).eq('id', id).maybeSingle();
    return (must('batch read', r) as unknown as SettlementBatchRow | null) ?? null;
  }

  /** Insert a batch with the next number for the campaign. Unique (campaign_id, batch_number) makes concurrent planners collide, not duplicate. */
  async insertBatch(row: Omit<SettlementBatchRow, 'id' | 'created_at' | 'updated_at'> & { requested_by?: string | null }): Promise<SettlementBatchRow> {
    const r = await this.admin.from('settlement_batches').insert(row).select(BATCH_COLUMNS).single();
    return must('batch insert', r) as unknown as SettlementBatchRow;
  }

  /** Compare-and-set on status. */
  async updateBatch(id: string, from: SettlementBatchStatus | readonly SettlementBatchStatus[], patch: Partial<SettlementBatchRow>): Promise<boolean> {
    let q = this.admin.from('settlement_batches').update(patch).eq('id', id);
    q = Array.isArray(from) ? q.in('status', [...from]) : q.eq('status', from as SettlementBatchStatus);
    const r = await q.select('id');
    return ((must('batch update', r) ?? []) as unknown[]).length > 0;
  }

  async insertSettlements(rows: { batch_id: string; offer_id: Hex; funding_amount: string; allocation_amount: string }[]): Promise<void> {
    if (rows.length === 0) return;
    must('settlements insert', await this.admin.from('settlements').upsert(rows, { onConflict: 'offer_id', ignoreDuplicates: true }));
  }

  async settledOfferIds(offerIds: readonly Hex[]): Promise<Set<Hex>> {
    if (offerIds.length === 0) return new Set();
    const r = await this.admin.from('settlements').select('offer_id').in('offer_id', [...offerIds]);
    return new Set(((must('settlements read', r) ?? []) as { offer_id: Hex }[]).map((x) => x.offer_id));
  }
}

// PostgREST sends/receives bytea as a hex string with a \x prefix.
export function encodeBytea(b: Uint8Array): string {
  return `\\x${Buffer.from(b).toString('hex')}`;
}

export function decodeBytea(v: string | Uint8Array): Uint8Array {
  if (v instanceof Uint8Array) return v;
  const s = v.startsWith('\\x') ? v.slice(2) : v;
  return Uint8Array.from(Buffer.from(s, 'hex'));
}
