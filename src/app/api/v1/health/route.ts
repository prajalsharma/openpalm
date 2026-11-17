// GET /v1/health — public. Says how fresh the liveness evidence is, so a
// client can tell "LIVE" from "LIVE as of a stale mirror". Never 5xx for a
// degraded dependency: status is reported in the body.
import { getOfferPublisher } from '@/lib/da';
import { OFFER_NAMESPACE_ID } from '@/lib/da/namespace';
import { expectedNetwork } from '@/lib/offer-indexer/codec';
import { CHAIN_CURSOR } from '@/lib/offer-indexer/liveness';
import { jsonResponse, route } from '@/server/http';
import { PUBLIC_HEADERS, publicPreflight, publicService } from '@/server/offers-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const OPTIONS = () => publicPreflight();

export const GET = route(async (req: Request) => {
  const { store, live } = publicService(req);
  const [cursor, head, ttl] = await Promise.all([
    store.getCursor(CHAIN_CURSOR).catch(() => null),
    live.chainHead().catch(() => null),
    live.globalTtl(),
  ]);
  let dbOk = true;
  const counts: Record<string, number> = {};
  try {
    for (const s of ['LIVE', 'ROOT_PENDING', 'SETTLEMENT_PENDING'] as const) {
      const page = await store.listOffers({ status: s, limit: 200 });
      counts[s] = page.items.length + (page.nextCursor ? 1 : 0);
    }
  } catch {
    dbOk = false;
  }
  const mirrorHeight = cursor && cursor.position > 0 ? cursor.position : null;
  const lag = head && mirrorHeight !== null ? Math.max(0, head.height - mirrorHeight) : null;
  const da = getOfferPublisher();
  const status = !dbOk ? 'down' : head === null || mirrorHeight === null || (lag ?? 0) > 120 ? 'degraded' : 'ok';
  return jsonResponse(
    {
      status,
      network: expectedNetwork(),
      namespace: OFFER_NAMESPACE_ID,
      database: dbOk ? 'ok' : 'error',
      chain: {
        headHeight: head?.height ?? null,
        mirrorHeight,
        mirrorLagBlocks: lag,
        mirrorUpdatedAt: (cursor?.detail?.lastBlockAt as string | undefined) ?? null,
      },
      globalTtl: { seconds: ttl.seconds, measured: ttl.measured, source: ttl.source, observedAtBlock: ttl.observedAtBlock, ...(ttl.note ? { note: ttl.note } : {}) },
      rootWindow: live.rootWindow(),
      da: { provider: da.name, ...da.status() },
      openOffers: counts, // "200+" is reported as 201
    },
    { headers: PUBLIC_HEADERS },
  );
});
