// GET /v1/offers/[offerId] → one offer, MIP-0006 single shape (includes offerBech32),
// plus overlappingOfferIds: other open offers spending any of the same coins.
import type { OfferStatus } from '@/types/offers';
import { OPEN_STATUSES } from '@/lib/offer-indexer/state-machine';
import { offerToJson } from '@/lib/offer-indexer/serialize';
import { HttpError, jsonResponse, parseParam, route } from '@/server/http';
import { PUBLIC_HEADERS, publicPreflight, publicService } from '@/server/offers-http';
import { offerIdParam } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ offerId: string }> };

export const OPTIONS = () => publicPreflight();

export const GET = route(async (req: Request, ctx: Ctx) => {
  const { store } = publicService(req);
  const id = parseParam((await ctx.params).offerId, offerIdParam, 'Offer');
  const offer = await store.getOffer(id);
  if (!offer) throw new HttpError(404, 'NOT_FOUND', 'Offer not found.');
  const inputs = await store.inputsFor([id]);
  const sharing = (await store.inputsByNullifiers(inputs.map((i) => i.nullifier))).filter((s) => s.offer_id !== id);
  const others = await store.offersByIds([...new Set(sharing.map((s) => s.offer_id))]);
  const overlapping = others
    .filter((o) => (OPEN_STATUSES as readonly OfferStatus[]).includes(o.status))
    .map((o) => o.offer_id)
    .sort();
  return jsonResponse(offerToJson(offer, inputs, { includeBech32: true, overlapping }), { headers: PUBLIC_HEADERS });
});
