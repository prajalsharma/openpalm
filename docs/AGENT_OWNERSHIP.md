# Agent ownership (OpenPalm 2.0 — Offer File architecture)

One working tree, strict file ownership. **Edit only files you own.** Need a change elsewhere (shared type, dependency, another module)? Put it in your final report under "Requests for lead". Do not run `npm install` or `next build`; do not commit. Lead-owned shared files: `package.json`, `tsconfig.json`, `vitest*.config.ts`, `src/types/**`, `src/lib/chain/types.ts`, `docs/{ARCHITECTURE*,IMPLEMENTATION_PLAN,AGENT_OWNERSHIP,API,TECHNICAL_DECISIONS,OFFER_FILES_RESEARCH}.md`, `.env.example`, `README.md`, `tests/helpers/**`.

| Agent | Role | Owns |
|---|---|---|
| 0 | Principal / integration | the lead-owned files above |
| 1 | Midnight Offer File engineer | `src/lib/midnight/offers/**`, `src/lib/midnight/wallet/**`, `src/lib/midnight/{config,encoding,errors,node,browser}/**` (existing), `src/lib/chain/**` except `types.ts`, `scripts/poc/**`, `scripts/deploy/**`, `tests/offers/**`, `docs/OFFER_FILE_VALIDATION_REPORT.md`, `next.config.ts`, `public/zk/**`, `scripts/copy-zk.mjs` |
| 2 | Compact / settlement engineer | `contracts/**`, `tests/contract/**`, `src/lib/midnight/server/**` (registry state reader), `src/lib/settlement/**` (settlement engine: offer selection, dedupe, merge, prove, balance, submit, reconcile), `tests/settlement/**` |
| 3 | Backend / offer indexer | `supabase/**`, `src/server/**`, `src/lib/database/**`, `src/lib/supabase/**`, `src/middleware.ts`, `src/app/api/**` except `src/app/api/ai/**`, `src/lib/offer-indexer/**` (MIP-0006 service, liveness monitor, status machine), `src/lib/da/**` (Celestia adapter, behind a flag), `scripts/indexer/**`, `tests/api/**` |
| 4 | Frontend / design | `src/app/**` except `src/app/api/**`, `src/components/**`, `src/styles/**`, `src/lib/ui/**`, `public/**` except `public/zk/**`, `postcss.config.mjs` |
| 5 | AI | `src/lib/ai/**`, `src/app/api/ai/**`, `tests/ai/**` |
| 6 | Security / QA | `tests/security/**`, `tests/e2e/**`, `playwright.config.ts`, `docs/{THREAT_MODEL,PRIVACY_BOUNDARY,SETTLEMENT_SECURITY}.md` |
| 7 | DevOps | `.github/workflows/**`, `scripts/smoke/**`, `docker/**`, `docs/DEPLOYMENT.md`, `docs/DEMO_WALKTHROUGH.md` |

## Seams (frozen)
* Offer domain types: `src/types/offers.ts`. Chain/wallet result types: `src/lib/chain/types.ts` (ChainAdapter gains offer methods — see below). App metadata: `src/types/domain.ts`.
* **Offer codec (Agent 1)** `src/lib/midnight/offers/codec.ts`: `encodeOffer(tx) → string`, `decodeOffer(bech32|bytes) → DecodedOffer`, `offerIdOf(bytes) → Hex`, `deriveLegs(tx) → {gives, wants}`, `inputNullifiers(tx)`. Pure (no network). Used by 2 and 3.
* **Offer builder (Agent 1)** `src/lib/midnight/offers/build.ts` (node, SDK wallet) and `src/lib/chain/adapter.ts` (browser, `makeIntent`): `buildPledgeOffer({ terms, giveAmount, wantAmount, backingCoin? }) → { bech32, decoded, receipt }`.
* **Registry reader (Agent 2)** `src/lib/midnight/server/read-registry.ts`: `readCampaignTerms(registryAddr, campaignId)`, `readCampaignChainState(registryAddr, campaignId)` → settled totals, locked, vault value, attestations.
* **Liveness source (Agent 3)** `src/lib/offer-indexer/liveness.ts`: `checkNullifiers(nullifiers: Hex[]) → Map<Hex, {spent, txHash?}>`, `isRootRecent(root)`, `globalTtl()` — all from the Midnight indexer.
* **Settlement engine (Agent 2)** `src/lib/settlement/engine.ts`: `planBatches(req: SettlementRequest, offers: DecodedOffer[], live: liveness) → SettlementBatch[]`, `executeBatch(batch) → SettlementBatch` (resolves after confirmation). Called by Agent 3's `POST /api/campaigns/[id]/settle`.
* HTTP API additions (Agent 3), MIP-0006 shaped: `POST /v1/offers {offer}` → `{offerId}`; `GET /v1/offers?campaignId&status&cursor`; `GET /v1/offers/[offerId]`; `GET /v1/health`; `GET /api/campaigns/[id]/pledge-summary` → `CampaignPledgeSummary`; `POST /api/campaigns/[id]/settle` (organizer/admin) → `SettlementBatch[]`.
* ChainAdapter (browser) additions: `buildPledgeOffer(...)`, `publishOffer(bech32)`, `listPledgeReceipts()`, `cancelByRespend(nullifier)` (spend the backing coin to self to kill all offers on it), `cancelAllocation(campaignId, amount)` (return tokens → refund while open), `readOfferStatus(offerId)`.

## Ground rules
No fabricated offers, tx ids or "success". Never mark LIVE/SETTLED without chain evidence. No secrets in logs/DB/LLM. Report only tests you ran, with counts.
