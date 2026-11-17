# Architecture migration: campaign escrow → Offer File pledges

Decision date 2026-11-06, after Midnight team feedback. The escrow-v1 build is preserved at git tag `escrow-v1` and in `contracts/CampaignEscrow.compact` for reuse of its attestation logic; it is **no longer the funding model**.

## Why (product)
See `docs/PRODUCT_BRIEF.md`: givers private, causes public, one pledge can back several relief campaigns, totals read from chain. Organiser verification is public attestations, not ZK-KYC (Midnight feedback).

## What changes

| escrow-v1 | OpenPalm 2.0 |
|---|---|
| One `CampaignEscrow` per campaign holding contributor coins | One shared **`OpenPalmRegistry`** contract: immutable campaign terms, per-campaign allocation-token issuance, campaign-indexed payment vaults, attestations. No per-campaign deploys. |
| Contribute = transfer coin into escrow | Pledge = **proven, imbalanced transaction** (give tUSD, want self-addressed campaign allocation token). Funds stay in the contributor's wallet. |
| Refund secret + refund circuit | Pledge dies when its backing coin is spent (by settlement elsewhere, or by the contributor spending it = cancel). After settlement, **`cancel`** returns allocation tokens for the payment until the campaign **locks** at target. |
| Milestone escrow with 2-of-3 release | Milestones + evidence hashes + 2-of-3 reviewer **attestations** (publication and milestone progress) — accountability, **not custody**. No claim that funds are locked per milestone. |
| Funding progress = Σ pot | Progress split into gross pledge demand / unique backing / overlapping (shared-nullifier) / **settled** (chain truth). |
| Per-campaign liquidity | One shared offer-discovery service (MIP-0006 shape; Celestia mirror evaluated) across all campaigns. |

## Preserved as-is
Brand, design system + pages (adapt copy and the pledge panel), AI copilot/evidence assistant (+ risk flags), Supabase auth/profiles/campaigns/milestones/reviewers/evidence/audit + RLS, admin/reviewer workflows, indexer idempotency pattern, security test harnesses, toolchain pins (Compact 0.31.1 / Ledger 8).

## Target system

```
Contributor browser ──makeIntent(payFees:false) / SDK offer builder──► proven offer (swapoffer1…)
        │                                                                      │ POST /v1/offers
        ▼                                                                      ▼
  Local vault (pledge receipts, no secrets of others)        Shared Offer Service (src/lib/offer-indexer, MIP-0006)
                                                               decode → derive gives/wants → verify proofs/roots →
                                                               nullifier + root liveness monitor → status machine
                                                                      │                      ▲ nullifiers/roots
                                                                      ▼                      │
Organizer/Admin ──► Settlement Engine (src/lib/settlement): pick LIVE offers of a campaign, dedupe shared nullifiers,
                    build registry `settle(campaignId, totalAlloc, totalPay)` call, prove, merge ≤N offers, balance (DUST), submit,
                    reconcile with Midnight indexer ───────────────────────────────────────► Midnight (Preview/Preprod/local)
                                                                                            OpenPalmRegistry · tUSD faucet
```

## Shared contract surface (Agent 2)
`contracts/OpenPalmRegistry.compact`
* `registerCampaign(id, metaCommitment, fundingColor, priceNum/priceDen or ratio, targetPay, maxAlloc, deadline, organizerKey, adminKey, reviewerKeys[3])` — immutable terms; allocation colour = `tokenType(campaignDomain(id), kernel.self())` known at registration.
* `settle(id, totalAlloc, totalPay)` — operator/organizer-gated below threshold, open at/after; checks price, cap, deadline; `kernel.mintShielded(campaignDomain(id), totalAlloc)`; `receiveShielded(pay)` into `vault[id]` (merge); updates sold/received; locks at target.
* `cancel(id, alloc, pay, recipient)` — return allocation tokens, refund from `vault[id]` while open.
* `withdraw(id, recipient)` — organizer, after lock (and optionally after admin publication attestation).
* `submitEvidence / attest(approve|reject)` 2-of-3 per campaign publication and per milestone — ported from CampaignEscrow (`votes`, `evidenceHash`, role keys).
* Admin can **suspend** (block further settle) but never move a vault.

## Phases
0. (done) audit, this doc, research record, decisions, ownership, shared types.
1. **PoC** (Agent 1 + Agent 2): Experiments 1–6 as scripts under `scripts/poc/`, results in `docs/OFFER_FILE_VALIDATION_REPORT.md`. Gate for everything below.
2. Registry contract + settlement engine + simulator tests.
3. Shared offer service, liveness monitor, Supabase `offers/offer_inputs/settlements` migrations, APIs.
4. UI: pledge panel, `/offers`, `/offers/[id]`, `/my-pledges`, `/verify/*`, dashboards updated; AI risk flags.
5. Security (offer-validity attacks, same-coin concurrency, settlement, indexer recovery) + E2E.
6. Network deployment, docs, demo.
