# OpenPalm architecture

*Private giving. Public proof.* Milestone-escrow crowdfunding on Midnight (Ledger 8).

## Toolchain (pinned — do not bump without the lead)

| Piece | Version | Why |
|---|---|---|
| Compact compiler | **0.31.1** (`compact update 0.31.1`) | Ledger 8 public networks. 0.34–0.36 target Ledger 9 and cannot deploy. |
| Compact language pragma | 0.23 | matches 0.31.1 |
| compact-runtime | 0.16.0 (via midnight-js-protocol 4.1.1) | pinned by Midnight.js 4.1.1 |
| Midnight.js | 4.1.1 | |
| ledger-v8 / onchain-runtime-v3 / zkir-v2 | 8.1.2 / 3.1.1 / 2.1.1 (npm overrides) | same as official midnight-examples |
| wallet-sdk / testkit-js | 1.2.0 / 4.1.1 | node scripts + devnet tests |
| DApp Connector API | 4.0.1 | browser wallet (Lace) |
| Proof server image | `midnightntwrk/proof-server:8.1.3` | |
| Node | 22+ | |

Reference implementation: `~/midnight-examples` (official), especially `examples/private-tip-jar` and `examples/*/ui` (browser bundling of WASM: async WASM + top-level await + Buffer/process polyfills).

## System

```
Browser (Next.js client)                     Next.js server (App Router)
 ├─ pages/components (Agent 3)                ├─ RSC pages read via Repository (src/server)
 ├─ ChainAdapter  ──────────┐                 ├─ /api/* routes (Agent 2), /api/ai/* (Agent 4)
 │   src/lib/chain (Agent 1)│                 ├─ server chain reader: indexer → decoded state
 │   DApp Connector 4.x ────┼─► Lace wallet   │   (src/lib/midnight/server, Agent 1)
 │   private state + local  │   (keys, DUST,  └─ Supabase (Postgres+RLS, Auth, private Storage)
 │   vault (IndexedDB)      │    proving)
 └──────────────────────────┴──► Midnight node / indexer / proof server
                                   CampaignEscrow (1 per campaign) · MockShieldedUSD (1 per network)
scripts/indexer (Agent 2): polls indexer per live campaign → idempotent transactions/audit_events
```

## Sources of truth

| Fact | Authority |
|---|---|
| Escrowed coins, totals, statuses, evidence hashes, votes, releases, refunds | **Chain** (indexer read of CampaignEscrow) |
| Campaign text, images, budget, FAQ, reviewer/beneficiary assignment, organizer verification, evidence files | Supabase |
| Role secrets, refund secrets, contribution receipts | **User's device only** (local vault; downloadable backup) |

The UI never shows a DB row as "confirmed on chain". A `transactions` row is `finalized` only after the indexer shows it. `live` requires the server to read the deployed contract and match every committed parameter.

## Contract: `contracts/CampaignEscrow.compact`

State machine:

```
FUNDING ──finalizeFunding (raised==target)──► FUNDED ──submitMilestoneEvidence──► IN_PROGRESS ──completeCampaign (all RELEASED)──► COMPLETED
   │  └─finalizeFunding (deadline passed, short)──► FAILED_REFUNDABLE  (refundContribution)
   └──── cancelCampaign (admin; from FUNDING/FUNDED/IN_PROGRESS) ──► CANCELLED (unapproved coins refundable, approved coins claimable)
Milestone: LOCKED → EVIDENCE_SUBMITTED → (2 approvals) APPROVED → (last coin claimed) RELEASED
                                       → (2 rejections) REJECTED → (new evidence, new round) EVIDENCE_SUBMITTED
```

* **Contribution** — `submitContribution(coin, milestone, refundCommit)`: the coin is a *new* coin with a fresh random nonce (never a wallet coin's nonce); stored in `pot` keyed by nonce; per-milestone cap = allocation (Σ allocations = target); deadline enforced with `blockTimeLt`.
* **Auth** — every role is `roleKey(role, campaignId, secret) = persistentHash([role, campaignId, sk])` fixed at deploy. Campaign id binding makes keys unlinkable across campaigns.
* **Review** — `votes[voteKey(m, round, slot)]` stops double voting per evidence round; 2 approvals → APPROVED; 2 rejections → REJECTED.
* **Payout** — `claimMilestoneCoin(nonce)` one coin per tx, `sendShielded` to `ownPublicKey()` (the caller), because contract `sendShielded` only notifies the caller. So the beneficiary submits the claim from their receiving wallet.
* **Refund** — `refundContribution(nonce)` checks `refundKey(nonce, secret) == refundCommitment[nonce]`.
* Milestones release in order (m+1 evidence needs m approved).
* Admin cannot move funds; cancel only opens refunds.

Privacy boundary: see `docs/PRIVACY_BOUNDARY.md`. Individual coin values ARE public.

## Who deploys

1. Organizer submits campaign → admin approves and assigns 3 reviewers + beneficiaries.
2. Each party opens the campaign's key page; their browser creates a per-campaign secret, keeps it in the local vault, and posts only the public key.
3. When all 7 keys exist, the admin deploys `CampaignEscrow` from the admin console (their wallet pays) and posts the address; the server verifies it on chain and marks the campaign `live`.

## Repo layout

```
contracts/            Compact sources, witnesses.ts, managed/ (compiled)
src/app/              pages (Agent 3) + api routes (Agent 2, ai → Agent 4)
src/components/       UI (Agent 3)
src/lib/chain/        ChainAdapter (types.ts = lead; impl Agent 1)
src/lib/midnight/     midnight-js providers, wallet, server reader (Agent 1)
src/lib/ai/           copilot + evidence assistant (Agent 4)
src/server/, src/lib/database/, src/lib/supabase/  (Agent 2)
src/types/            shared types (lead)
supabase/             migrations, seed (Agent 2)
scripts/              deploy (Agent 1), indexer (Agent 2), smoke (Agent 6)
tests/contract|devnet  (Agent 1)  tests/api (Agent 2)  tests/ai (Agent 4)  tests/security|e2e (Agent 5)
```
