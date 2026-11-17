// Shared helpers for the public offer endpoints (/v1/*, pledge-summary).
// Public = unauthenticated, rate-limited per IP, chain/offer-derived facts only.
import type { SupabaseClient } from '@supabase/supabase-js';
import { offerService } from '@/lib/offer-indexer';
import { HttpError, supabaseNotConfigured } from './http';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { clientKey, enforceRateLimit, publicReadLimiter, type RateLimiter } from './rate-limit';

/** Public CORS: the offer book is a shared, cross-origin discovery service (MIP-0006). */
export const PUBLIC_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export function publicPreflight(): Response {
  return new Response(null, { status: 204, headers: PUBLIC_HEADERS });
}

export function publicService(req: Request, limiter: RateLimiter = publicReadLimiter) {
  enforceRateLimit(limiter, clientKey(req));
  const admin: SupabaseClient | null = getSupabaseAdminClient();
  if (!admin) throw supabaseNotConfigured();
  return { admin, ...offerService(admin) };
}

/** Resolve a campaign row id from a uuid or a 32-byte chain campaign id. 404 if unknown or not public. */
export async function resolveCampaignId(admin: SupabaseClient, ref: string, opts: { requirePublic?: boolean } = {}): Promise<string> {
  const col = /^[0-9a-f]{64}$/.test(ref) ? 'chain_campaign_id' : 'id';
  const { data, error } = await admin.from('campaigns').select('id,app_status').eq(col, ref).maybeSingle();
  if (error) throw new HttpError(500, 'INTERNAL', 'A database operation failed.');
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  if (opts.requirePublic && !['live', 'suspended'].includes(data.app_status as string)) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  return data.id as string;
}
