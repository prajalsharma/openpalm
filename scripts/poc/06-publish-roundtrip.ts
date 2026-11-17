// Experiment 6-lite: publication round trip (Celestia deferred per D7).
//   npx tsx scripts/poc/06-publish-roundtrip.ts                       file + service-codec round trip
//   OFFERS_API_URL=http://localhost:3000 npx tsx scripts/poc/06-publish-roundtrip.ts   + POST/GET /v1/offers
// Uses the REAL WASM-proven offer from experiment 1 (tests/offers/fixtures/wasm-proven-offer.bin).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodeOffer, encodeOffer, offerIdOf } from '../../src/lib/midnight/offers/codec';
import { localOfferCodec } from '../../src/lib/offer-indexer/codec';
import { OUT_DIR, run, sha } from './common';

void run('06-publish-roundtrip', async () => {
  const bytes = new Uint8Array(readFileSync(path.join(process.cwd(), 'tests', 'offers', 'fixtures', 'wasm-proven-offer.bin')));
  const bech32 = encodeOffer(bytes);
  const id = offerIdOf(bytes);
  // DA stand-in: the MIP-0006 blob is the raw tx bytes, no envelope
  const blobFile = path.join(OUT_DIR, `06-blob-${id.slice(0, 16)}.bin`);
  writeFileSync(blobFile, bytes);
  const back = new Uint8Array(readFileSync(blobFile));
  const fromBlob = decodeOffer(back, { network: 'preview' });
  const fromString = decodeOffer(bech32, { network: 'preview' });
  const svc = await localOfferCodec.decodeOffer(bech32);
  const svcVerify = await localOfferCodec.verifyProofs!(bytes);
  const fileRoundTrip = {
    blobFile: path.relative(process.cwd(), blobFile),
    offerId: id,
    blobSha256EqualsOfferId: sha(back) === id,
    idFromBlob: fromBlob.offerId === id,
    idFromBech32: fromString.offerId === id,
    serviceCodecId: svc.offerId === id,
    serviceCodecLegsMatch: JSON.stringify(svc.gives, (_k, v) => (typeof v === 'bigint' ? `${v}` : v)) === JSON.stringify(fromBlob.gives, (_k, v) => (typeof v === 'bigint' ? `${v}` : v)),
    serviceProofPresent: svc.proofPresent,
    serviceMarkers: svc.markers,
    serviceVerifyProofs: svcVerify.ok,
    namespace: 'mn-swap-v1 (Celestia publication deferred, D7)',
  };
  let api: Record<string, unknown> = { status: 'NOT RUN: OFFERS_API_URL not set (no OpenPalm server running here; the store is the shared Supabase project, so this PoC does not write to it uninvited)' };
  const base = process.env.OFFERS_API_URL?.replace(/\/$/, '');
  if (base) {
    const t0 = Date.now();
    const post = await fetch(`${base}/v1/offers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ offer: bech32 }) });
    const postBody = (await post.json()) as Record<string, unknown>;
    const get = await fetch(`${base}/v1/offers/${id}`);
    const getBody = (await get.json()) as Record<string, unknown>;
    api = { postStatus: post.status, postBody, getStatus: get.status, getOfferIdMatches: getBody.offerId === id, getBody, ms: Date.now() - t0 };
  }
  const ok = Object.entries(fileRoundTrip).every(([k, v]) => typeof v !== 'boolean' || v || k === 'x');
  return { ok, network: 'preview network id embedded; offline', fileRoundTrip, api };
});
