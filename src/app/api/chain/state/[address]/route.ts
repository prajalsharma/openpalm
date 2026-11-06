// GET /api/chain/state/[address] — public CampaignEscrow state read server-side from
// the indexer. bigints as decimal strings. Never cached.
import { readOnChainStateOrThrow, serializeState } from '@/server/chain';
import { jsonResponse, parseParam, route } from '@/server/http';
import { clientKey, enforceRateLimit, RateLimiter } from '@/server/rate-limit';
import { hex32 } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ address: string }> };
const limiter = new RateLimiter(120, 60_000);

export const GET = route(async (req: Request, ctx: Ctx) => {
  const address = parseParam((await ctx.params).address, hex32, 'Contract');
  enforceRateLimit(limiter, clientKey(req));
  const state = await readOnChainStateOrThrow(address);
  return jsonResponse(serializeState(state), { status: 200, headers: { 'cache-control': 'no-store, max-age=0' } });
});
