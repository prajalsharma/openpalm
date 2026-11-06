# OpenPalm threat model

Owner: Agent 5 (Security/QA). Status: 2026-11-06, written against `contracts/CampaignEscrow.compact` (Compact 0.31.1), `supabase/migrations/0001–0003`, `docs/API.md`, and `src/lib/ai/**` as they stood that day. Companion: `docs/PRIVACY_BOUNDARY.md`. Evidence for each "mitigated" claim is a test or a code line; where there is none it says **unverified**.

## 1. Assets

| ID | Asset | Where | Impact if lost / exposed |
|---|---|---|---|
| A1 | Escrowed contributions (shielded coins in `pot`) | CampaignEscrow | Theft or permanent lock of donor money |
| A2 | Role secrets (organizer, admin, reviewers, beneficiaries) | Browser IndexedDB vault + user backup | Impersonation (vote, claim, cancel) or loss of ability to act |
| A3 | Refund secrets | Browser vault + backup | Stolen refund (only if the campaign is refundable) or no refund possible |
| A4 | Contributor identity | Contributor's wallet | De-anonymisation of donors |
| A5 | Evidence files | Private Supabase bucket `evidence` | Leak of invoices / personal data; forged approval if swapped |
| A6 | Campaign metadata and deploy parameters | Supabase + `metadataCommitment`, sealed fields | Contributors fund a campaign whose on-chain rules differ from the page |
| A7 | Platform credentials (Supabase service role, Anthropic key, admin wallet) | Server env / admin's Lace | Full DB access; LLM spend; cancel power |
| A8 | Integrity of displayed state ("funded", "approved", "live") | UI, Supabase `transactions`, indexer | Users act on fake status |

## 2. Actors and what they can do

| Actor | Legitimate capability | Trust |
|---|---|---|
| Contributor | Contribute (no identity), refund own coin when refundable | Untrusted |
| Organizer | Draft campaign, submit evidence hashes (in order) | Untrusted for funds; trusted to describe the project honestly (reviewers check) |
| Reviewer ×3 | One vote per slot per evidence round | Trusted as a 2-of-3 quorum |
| Beneficiary ×3 (one per milestone, may coincide) | Claim coins of *their* milestone once APPROVED | Trusted to receive |
| Platform admin | Approve campaigns, assign reviewers, **deploy the contract**, cancel on chain | Trusted for deploy-parameter integrity and liveness; **cannot move funds** on chain |
| Platform operator (OpenPalm infra) | Runs Next.js, Supabase, indexer job | Trusted for availability and for the off-chain view; not for funds |
| Indexer / RPC / proof-server provider | Serves chain reads, relays txs, (Lace) proves | Can see IPs/timing, can lie about reads, can censor |
| LLM provider (Anthropic) | Receives drafts and evidence for summaries | Sees that content; advisory output only |
| Observer | Reads the public ledger and mempool | Untrusted |

## 3. Trust boundaries

1. **Browser ↔ chain.** Authorization is *only* the ZK proof of a witness secret matching a sealed key. `ownPublicKey()` is a prover-chosen value and proves nothing about who you are; the contract uses it only as the payout destination (see T-S3).
2. **Browser ↔ Next.js API.** Supabase session cookie; zod-validated bodies; `docs/API.md` forbids secrets in any body.
3. **Next.js ↔ Supabase.** User JWT (RLS-scoped) for user reads; service role server-side only.
4. **Next.js ↔ indexer.** Server reads chain state to promote a campaign to `live` and to finalize tx rows. Indexer is not trusted to originate funds, but a lying indexer can mislead the UI.
5. **Next.js ↔ LLM.** Untrusted content (drafts, evidence) crosses into a third-party model; results are advisory.
6. **Admin console ↔ chain deploy.** The admin's wallet deploys with parameters from `/deploy-params`. This is the single most trusted step (T-T1).

## 4. Threats (STRIDE)

Severity: High / Medium / Low / Info. "Test" = file under `tests/security/` that pins the behaviour.

### 4.1 On-chain

| ID | STRIDE | Threat | Mitigation | Residual / severity |
|---|---|---|---|---|
| T-S1 | Spoofing | Non-reviewer votes; reviewer of another campaign votes; organizer/admin/beneficiary secret used as reviewer | `reviewerSlot()` compares `roleKey("openpalm:reviewer", campaignId, sk)` to sealed keys. Test: `review.sim` "rejects votes from non-reviewers" (6 secret kinds incl. zero and other-campaign) | None found |
| T-S2 | Spoofing | Wrong beneficiary claims; beneficiary of m0 claims m1's coin | Claim checks the key of `coinMilestone[nonce]`'s beneficiary. Test: `payout-refund.sim` | None found |
| T-S3 | Spoofing / Tampering | Front-run: observer copies a pending claim/refund and redirects the payout to their wallet | The secret is a private witness; the payout output (`sendShielded(coin, ownPublicKey())`) is part of the proven transcript, so changing the recipient needs a new proof, which needs the secret. Replaying the identical tx pays the original recipient and then fails on the spent nonce. | Relies on Midnight ledger binding the proof to the tx's Zswap outputs. **Unverified in this repo** (simulator does not prove). Info |
| T-S4 | Spoofing | Role key set to `roleKey(role, id, 0x00…)` by a buggy key page / deploy script → anyone with an empty vault acts as that role (witnesses default to zero bytes) | None on chain | **Low (L-3).** Add an off-chain deploy check that no key equals the zero-secret key; or constructor assert |
| T-S5 | Spoofing | Contributor's client commits refund with a zero secret → first caller after failure steals the refund | None on chain. Test: `payout-refund.sim` "CLIENT DUTY" demonstrates theft | **Low (L-2).** Client duty; cheap on-chain guard: `assert(refundCommit != refundKey(coin.nonce, zero))` |
| T-T1 | Tampering | Admin deploys with parameters that differ from the approved campaign: own keys as reviewers/beneficiaries (→ admin can approve and claim everything), a **free-mint token color**, or a different deadline | Server promotes to `live` only after reading the contract and matching campaignId, metadataCommitment, target, allocations and all 7 keys (`docs/API.md`) | **Medium (M-2).** `compareDeployment` in `src/server/chain.ts` checks campaignId, metadataCommitment, target, deadline, allocations and all 8 keys, but **not `tokenColor`** — and `DeployCampaignParams` (`src/lib/chain/types.ts`) has no `tokenColor` field to compare against. A deploy with a free-mint or attacker-minted color lets anyone fill the campaign with worthless coins and show "funded"; `metadataCommitment` does not cover it either unless the canonical JSON includes the color. Contributors should also be able to re-run this check client-side (verify page) |
| T-T2 | Tampering | Overfund a milestone / exceed target | Per-milestone cap; Σ allocations = target in constructor. Test: `contribution.sim` | None found |
| T-T3 | Tampering | Wrong color, zero value, duplicate nonce, invalid milestone id | Asserts. Test: `contribution.sim` | None found |
| T-T4 | Tampering | Double vote (approve→approve, approve→reject) | `votes[voteKey(m, round, slot)]`. Test: `review.sim` | None found |
| T-T5 | Tampering | Double payout / refund-after-claim / claim-after-refund | `pot.remove` + `spentCoins`; refund of APPROVED milestone blocked after cancel. Test: `payout-refund.sim` | None found |
| T-T6 | Tampering | Out-of-order evidence (m1 before m0 approved) | Explicit ordering asserts. Test: `review.sim` | None found |
| T-T7 | Tampering | Arithmetic: `milestoneOpenCoins - 1` underflow; Uint<128> overflow on add | Counter equals number of pot coins of that milestone (claims and refunds both decrement exactly once per removed coin); overflow cast rejects. Test: `payout-refund.sim` multi-coin claim, `contribution.sim` huge value | None found |
| T-R1 | Repudiation | Reviewer denies a vote | Vote is a public ledger entry by slot | Slot→person mapping is off-chain (Supabase); audit trail there |
| T-I1 | Info disclosure | Contributor identity, secrets on ledger | See PRIVACY_BOUNDARY §1. Test: `privacy.sim` full-lifecycle scan | Residuals R1–R10 |
| T-D1 | DoS (liveness) | **Funds locked indefinitely:** organizer never submits evidence; 1 approve + 1 reject with third reviewer absent; endless REJECTED rounds; reviewers lose keys | Only `cancelCampaign` (admin) unlocks refunds. Test: `payout-refund.sim` "LIVENESS" shows nothing time-based unlocks it, years later | **Medium (M-1).** Single admin key is the only exit. If it is lost, funds of unapproved milestones are locked forever. Fix: a sealed per-milestone review deadline after which anyone may move the campaign to a refundable state |
| T-D2 | DoS (griefing) | Dust contributions: N one-unit coins → beneficiary needs N claim txs (each pays DUST); `RELEASED`/`completeCampaign` need all of them. With the free-mint tUSD on testnet this costs an attacker only fees | None | **Low (L-1).** Add a sealed `minContribution`, or a multi-coin claim |
| T-D3 | DoS (griefing) | Front-runner copies a pending contribution's public nonce, or takes a milestone's last room → victim's tx fails | None (victim retries) | Low/Info; attacker pays for their own coin. Test: `contribution.sim` |
| T-D4 | DoS | Admin cancels just before the 2nd approval / before beneficiary claims | Approved coins stay claimable after cancel | Accepted admin power (Info). Admin cannot block an already-APPROVED milestone |
| T-E1 | Elevation | Admin moves funds | No circuit lets the admin key spend; cancel produces no Zswap input/output. Test: `payout-refund.sim` "admin cancel moves no coin" | Depends on T-T1 (deploy integrity) |
| T-E2 | Elevation | Collusion: 2 reviewers + beneficiary release a milestone on fake evidence | 2-of-3 quorum is the design | **Accepted.** API requires 3 distinct reviewers ≠ organizer; it does **not** forbid a reviewer also being a beneficiary — recommend it does (Info) |

### 4.2 Off-chain

| ID | STRIDE | Threat | Mitigation (where) | Residual / severity |
|---|---|---|---|---|
| O-1 | Info | Anon reads drafts, reviewer profile ids, evidence rows/paths | RLS: anon sees `live` campaigns only; `evidence.storage_path` column not granted; views mask file names and profile ids (`0002_rls.sql`) | Tested: `tests/security/api-authz.test.ts` (PGlite RLS harness): anon sees live only, drafts hidden from other users, `storage_path` unreadable by every end-user role, public evidence view masks file names, beneficiary/contributor cannot read evidence rows or objects |
| O-2 | Info | Direct Storage API read of another campaign's evidence | `evidence_objects_read` requires `can_access_evidence(campaign)`; server hands out 300 s signed URLs | Signed URLs are bearer tokens for 5 min (shareable). Low |
| O-3 | Tampering | Organizer edits workflow columns (status, keys, contract address) via PostgREST | `guard_campaigns` trigger + RLS `with check` | `token_color` is not in the "immutable once live" list of the trigger (admins could change it after live); UI must display the **on-chain** color. Low — failing test `api-authz.test.ts` "even an admin cannot change token_color of a live campaign". Organizer can pick `chain_campaign_id` on insert (unique, so no collision). Info |
| O-4 | Elevation | Contributor hits admin routes | `requireUser(['admin'])` in API (Agent 2) | Static gate check per route in `api-authz.test.ts`; routes are not executed (no HTTP-level test yet). Low |
| O-5 | Tampering | Fake "finalized" tx rows posted to `/api/transactions` | Stored `pending`; only the indexer finalizes; UI never shows a DB row as confirmed | Rate-limited spam possible. Low |
| O-6 | Tampering | Evidence swapped after review | Reviewers approve on chain against `evidenceHash`; `/committed` checks on-chain hash = record sha256 | UI must show hash match before a reviewer votes. **Unverified** |
| O-7 | Info / Tampering | Prompt injection in campaign text or evidence → AI summary says "all requirements met" | Untrusted content is delimited (`delimitUntrusted`), system prompt says ignore instructions, zod-validated output, advisory only (`src/lib/ai/**`, Agent 4) | Model may still be steered; reviewers must read the file. Low (advisory) |
| O-8 | Info | Evidence (invoices, personal data) sent to LLM provider | Only on explicit request by an authorized user (`loadEvidenceForAI` access check) | Third-party processing; disclose in privacy notice. Info |
| O-9 | Tampering (XSS) | Campaign text with HTML/JS | React escaping; `static-leaks.test.ts` flags any `dangerouslySetInnerHTML`; `cover_image_url` must be `https://` (DB check) | Markdown renderer (if added) must sanitise. **Re-run static checks at integration** |
| O-10 | Info | Secrets in logs, DB, API bodies, LLM prompts | `docs/API.md` forbids; `static-leaks.test.ts` greps `src/**` for secret identifiers reaching fetch/console/logger/db-write/upload/LLM/analytics, and for any mention of secrets in server code | Grep, not data flow: renamed variables escape it. Low |
| O-11 | Info / DoS | Vault (IndexedDB) lost, cleared or read by XSS / extensions | Downloadable backup; CSP (lead/Agent 3) | Same-origin XSS can read the vault → steal refund/role secrets. **Medium if any XSS exists**; no CSP verified yet |
| O-12 | Spoofing | Lying indexer/RPC shows wrong state | Server `live` check reads indexer; users can verify via a different indexer | Single indexer provider; Info |
| O-13 | Info | Public env leaks server keys | `static-leaks.test.ts` rule `public-env-secret` (`NEXT_PUBLIC_*SECRET|SERVICE_ROLE|ANTHROPIC…`) | — |

## 5. Admin powers (summary)

* **Can:** approve/reject campaigns, assign reviewers and beneficiaries off-chain, deploy (choosing every sealed parameter), cancel on chain (FUNDING/FUNDED/IN_PROGRESS), suspend off-chain.
* **Cannot (enforced on chain):** spend or redirect any escrowed coin; vote; claim; refund someone else's coin; cancel a FAILED/COMPLETED/CANCELLED campaign; make an APPROVED milestone's coins refundable.
* **Caveat:** "cannot move funds" holds only if the deployed keys are the ones the parties registered (T-T1). Contributors should check the verify page before giving.

## 6. Open items

1. M-1 liveness timeout (contract change; lead/Agent 1 decision).
2. M-2 add `tokenColor` to `DeployCampaignParams` and to `compareDeployment` (compare with the network's configured tUSD color), and show it on the public verify page.
3. L-1/L-2/L-3 hardening asserts (contract change).
4. HTTP-level route tests (execute handlers with mocked sessions); RLS tests now exist.
7. Next.js returns HTTP 200 (not 404) for `notFound()` on `/campaign/[slug]` and `/verify/[address]` because the root `loading.tsx` starts streaming first (`tests/e2e/public.spec.ts`, 2 failing).
5. CSP for the vault page; re-run `static-leaks.test.ts` at integration.
6. Devnet confirmation of T-S3 (proof binds the payout output) and that `receiveShielded` rejects a coin not actually created in the tx.
