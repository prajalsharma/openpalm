// GET /api/campaigns/[id]/pledge-summary — public, rate-limited.
// [id] = campaign uuid or 32-byte chain campaign id. Gross / unique / overlapping
// are offer-derived; settled + locked are read from the registry, never the DB.
import { campaignPledgeSummary } from '@/lib/offer-indexer/summary';
import { getRegistryReader } from '@/lib/offer-indexer/seams';
import { HttpError, jsonResponse, parseParam, route } from '@/server/http';
import { PUBLIC_HEADERS, publicPreflight, publicService, resolveCampaignId } from '@/server/offers-http';
import { campaignRef } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const OPTIONS = () => publicPreflight();

export const GET = route(async (req: Request, ctx: Ctx) => {
  const { admin, store } = publicService(req);
  const ref = parseParam((await ctx.params).id, campaignRef, 'Campaign');
  const id = await resolveCampaignId(admin, ref, { requirePublic: true });
  const summary = await campaignPledgeSummary(store, id, await getRegistryReader());
  if (!summary) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  return jsonResponse(summary, { headers: PUBLIC_HEADERS });
});
