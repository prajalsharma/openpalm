// GET /api/campaigns/[id]/activity — transactions + audit events (anyone; RLS-scoped).
import { AUDIT_EVENT_COLUMNS, TRANSACTION_COLUMNS } from '@/lib/database/columns';
import { toAuditEvent, toChainTransaction } from '@/lib/database/mappers';
import type { AuditEventRow, TransactionRow } from '@/lib/database/rows';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { HttpError, dbError, jsonResponse, parseParam, route, supabaseNotConfigured } from '@/server/http';
import { uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const db = await createSupabaseServerClient();
  if (!db) throw supabaseNotConfigured();
  const { data: c, error: cErr } = await db.from('campaigns').select('id').eq('id', id).maybeSingle();
  if (cErr) dbError('campaign read', cErr);
  if (!c) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  const [tx, ev] = await Promise.all([
    db.from('transactions').select(TRANSACTION_COLUMNS).eq('campaign_id', id).order('created_at', { ascending: false }).limit(200),
    db.from('audit_events').select(AUDIT_EVENT_COLUMNS).eq('campaign_id', id).order('created_at', { ascending: false }).limit(200),
  ]);
  if (tx.error) dbError('transactions read', tx.error);
  if (ev.error) dbError('audit read', ev.error);
  return jsonResponse({
    transactions: ((tx.data ?? []) as unknown as TransactionRow[]).map(toChainTransaction),
    events: ((ev.data ?? []) as unknown as AuditEventRow[]).map(toAuditEvent),
  });
});
