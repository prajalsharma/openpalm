// POST /v1/offers  { offer: "swapoffer1…" } → { offerId, status, statusReason, campaignId }
//   Public, rate-limited, body ≤ 64 KB. Idempotent: the same bytes return the
//   existing row (200) instead of 201. gives/wants and the campaign come from
//   the transaction itself; the body accepts no other field.
// GET  /v1/offers?campaignId&status&cursor&limit → { items, nextCursor }
//   MIP-0006 list shape (offerId, no offerBech32).
import { getOfferPublisher } from '@/lib/da';
import { IngestError, ingestOffer } from '@/lib/offer-indexer/ingest';
import { offerToJson } from '@/lib/offer-indexer/serialize';
import { HttpError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { PUBLIC_HEADERS, publicPreflight, publicService } from '@/server/offers-http';
import { offerSubmitLimiter } from '@/server/rate-limit';
import { offerListQuerySchema, submitOfferSchema } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_OFFER_BODY = 64 * 1024 + 256;

export const OPTIONS = () => publicPreflight();

export const POST = route(async (req: Request) => {
  const { store, live } = publicService(req, offerSubmitLimiter);
  const body = await parseJsonBody(req, submitOfferSchema, MAX_OFFER_BODY);
  try {
    const r = await ingestOffer(body.offer, { store, live, publisher: getOfferPublisher() });
    return jsonResponse(
      { offerId: r.offerId, status: r.status, statusReason: r.statusReason, campaignId: r.campaignId, created: r.created },
      { status: r.created ? 201 : 200, headers: PUBLIC_HEADERS },
    );
  } catch (e) {
    if (e instanceof IngestError) {
      if (e.code === 'PAYLOAD_TOO_LARGE') throw new HttpError(413, 'PAYLOAD_TOO_LARGE', e.message);
      throw new HttpError(422, 'INVALID_OFFER', e.message, e.detail ? { reason: e.detail } : undefined);
    }
    throw e;
  }
});

export const GET = route(async (req: Request) => {
  const { store } = publicService(req);
  const q = offerListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams.entries()));
  const page = await store.listOffers({ campaignId: q.campaignId, status: q.status, cursor: q.cursor ?? null, limit: q.limit });
  const inputs = await store.inputsFor(page.items.map((o) => o.offer_id));
  const items = page.items.map((o) => offerToJson(o, inputs.filter((i) => i.offer_id === o.offer_id)));
  return jsonResponse({ items, nextCursor: page.nextCursor }, { headers: PUBLIC_HEADERS });
});
