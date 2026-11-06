# OpenPalm privacy boundary

Owner: Agent 5 (Security/QA). Scope: `contracts/CampaignEscrow.compact` as compiled with Compact 0.31.1, the witnesses in `contracts/witnesses.ts`, and the off-chain rules in `docs/API.md` and `docs/ARCHITECTURE.md`.

This page lists only what the contract or a test actually enforces. Where a property depends on the client, the wallet or the Midnight ledger rather than on OpenPalm code, it says so. Anything not listed here is not claimed.

**In one sentence:** the chain does not record *who* contributed, but it does record *how much* each contribution was, which milestone it went to, and when. Every reviewer *slot's* vote is public. A payout or refund can be linked to a wallet by someone who already suspects that wallet.

## 1. Private: never written to the public ledger

| Item | Where it lives | Why it is not on chain | How to verify |
|---|---|---|---|
| Contributor identity (wallet coin public key) | Contributor's wallet | `submitContribution` calls no witness and stores no caller key. `ownPublicKey()` is not read in that circuit. | `tests/security/privacy.sim.test.ts` → "full lifecycle…" scans every public byte string for each contributor's submitting key. Read the circuit: no `ownPublicKey()`, no witness. |
| Nonce of the contributor's *wallet* coin | Contributor's wallet | The escrow stores a NEW coin with a fresh nonce; the wallet coin is spent by the wallet, not by the contract. | Same test scans for simulated wallet-coin nonces. **On chain this depends on the client actually using a fresh nonce** (see §3, R5). |
| Role secrets (organizer, admin, 3 reviewers, 3 beneficiaries) | Device-local vault (IndexedDB) | Only `roleKey(role, campaignId, sk) = persistentHash([role, campaignId, sk])` is stored (sealed, set at deploy). | Privacy test scans all 8 secrets per campaign across 3 campaigns. |
| Contributor refund secrets | Device-local vault | Only `refundKey(nonce, secret) = persistentHash(["openpalm:refund", nonce, secret])` is stored in `refundCommitment`. | Privacy test scans every refund secret. `payout-refund.sim.test.ts` shows a wrong/other contributor's secret is rejected. |
| Payout and refund *wallet* keys | Recipient's wallet | `sendShielded(…, ownPublicKey(), …)` creates a shielded output; the ledger stores only `spentCoins[nonce] = true/false`. | Privacy test scans each payout/refund wallet key; `privacy.sim.test.ts` "RESIDUAL" test shows the output goes to the caller's key and that key is not in the ledger. |
| Linkage of one person across campaigns | — | Role keys bind `campaignId`, so one secret reused in two campaigns yields unrelated keys. | Privacy test: campaign A's reviewer secret, hashed for campaign B, is absent from B's ledger. Holds only if every campaign has a distinct `campaignId` (server assigns 32 random bytes, `docs/API.md`). |

## 2. Public by design (shown to users before they contribute)

The exact set of public ledger fields is pinned in `tests/security/privacy.sim.test.ts` (`EXPECTED_PUBLIC_FIELDS`). Adding a field fails that test until this table is updated.

| Field(s) | What it reveals |
|---|---|
| `campaignId`, `metadataCommitment`, `tokenColor`, `fundingTarget`, `deadline` | Campaign parameters. `metadataCommitment` is a hash of the off-chain campaign JSON. |
| `organizer`, `platformAdmin`, `reviewers[0..2]`, `milestoneBeneficiary[0..2]` | Role *public keys* (hashes). They do not reveal secrets, but anyone who knows the off-chain slot assignment knows which person is behind each key. |
| `milestoneAllocation[m]`, `milestoneRaised[m]`, `totalRaised`, `releasedTotal`, `refundedTotal` | All amounts. |
| `pot[nonce]` (full `QualifiedShieldedCoinInfo`: nonce, color, **value**, mt_index) | **Every individual contribution's value.** The contract needs the whole coin to spend it later. |
| `coinMilestone[nonce]` | Which milestone each contribution funds. |
| `refundCommitment[nonce]` | A hash; not linkable to a person without the secret. |
| `spentCoins[nonce]` | Whether each coin left escrow, and whether as a release (`true`) or a refund (`false`). |
| `contributionCount`, `milestoneOpenCoins[m]` | Number of contributions and of coins still escrowed per milestone. |
| `milestoneStatus[m]`, `status` | State machine position. |
| `evidenceHash[m]`, `evidenceRound[m]` | SHA-256 of the evidence file and how many times it was (re)submitted. The file itself is off chain in a private bucket. |
| `votes[voteKey(m, round, slot)] = { milestone, round, slot, approve }`, `approvalCount[m]`, `rejectionCount[m]` | **Each reviewer slot's decision on each round.** Slots map to people via the off-chain assignment. |
| Circuit name and time of every transaction | Which action ran (contribute, claim, refund, vote, cancel…) and when. Not a ledger field; visible in every transaction. |

Verify: `privacy.sim.test.ts` → "intended disclosures DO appear" asserts coin values, nonces as pot keys, allocations, raised amounts, evidence hash, vote slots + decisions, approval/rejection counts, refund commitments and reviewer keys are readable from the decoded ledger.

## 3. Residual (accepted, stated, not solved)

| # | Residual | Why it exists | What a user should know |
|---|---|---|---|
| R1 | Coin values are public. | `pot` stores full coins. | A unique amount (e.g. 1,337.42) at a known time may identify you to someone who knows you gave that amount. Use round amounts. |
| R2 | Counts and timing are public. | Every circuit run is a public transaction with a time. | A contribution right after you announced one is linkable by timing. |
| R3 | Circuit names are public. | Midnight transactions expose the entry point. | Observers can see that *a* refund or *a* claim happened. |
| R4 | Payout/refund recipient is confirmable by guessing. | The output nonce is derived from the public pot nonce; anyone who guesses the recipient's coin public key can recompute the commitment and check it. | Someone who already suspects your wallet can confirm a refund/payout went to it. They cannot discover it otherwise. |
| R5 | Fresh-nonce requirement is a **client duty**. | The contract cannot distinguish a fresh nonce from a wallet coin's nonce. A reused nonce makes the pot entry a linkability oracle for that wallet coin. | Enforced only by the OpenPalm client (Agent 1's adapter). Not tested on chain yet. The tUSD faucet's minted coin nonce is public, so contributing a minted coin directly would link it. |
| R6 | Zero-secret refund commitments are refundable by anyone. | `witnesses.refundSecret` returns 32 zero bytes for an unknown coin, so a commitment built with a zero secret matches any caller. | Client must generate a random 32-byte secret per contribution. Test: `payout-refund.sim.test.ts` "CLIENT DUTY…". |
| R7 | DUST fee linkability is not analysed. | Fees are paid by the submitting wallet in DUST; whether that links a contribution to a wallet is a Midnight wallet/ledger property this project has not studied. | **No claim is made** about fee unlinkability. |
| R8 | Device-local secrets are lost if not backed up. | Role and refund secrets exist only in the browser vault. | Losing them means a reviewer cannot vote, a beneficiary cannot claim, and a contributor cannot refund. Nobody, including OpenPalm, can recover them. Download the backup. |
| R9 | Reviewer votes are attributable to people. | Votes record the slot; the slot→person assignment is off-chain and may be shown in the UI. | Reviewers' decisions are public once their assignment is known. |
| R10 | Indexer / RPC / proof-server operators see request metadata. | Reads and proof requests go to third-party services (indexer, node, proof server via Lace). | IP addresses and query timing are visible to those operators. Not mitigated in-app. |

## 4. Off-chain boundary

| Data | Stored where | Who can read |
|---|---|---|
| Campaign text, images, FAQ, budget | Supabase `campaigns` (public once `live`) | Anyone (live), organizer + admin (draft) |
| Reviewer/beneficiary assignment | Supabase | Per RLS (Agent 2); see `docs/THREAT_MODEL.md` |
| Evidence files | Private Supabase bucket `evidence`; 300 s signed URLs | Organizer, the 3 assigned reviewers, admin |
| Tx hashes submitted by the client | Supabase `transactions` (`pending` until the indexer confirms) | Anyone; never treated as proof |
| Role secrets, refund secrets, receipts | Browser IndexedDB vault + user-downloaded backup | The device only. `docs/API.md` states no endpoint accepts them; `tests/security/static-leaks.test.ts` greps `src/**` for secret→sink flows. |
| AI prompts | Anthropic API | Campaign draft text and evidence the caller is allowed to read. Never secrets (static check). |

## 5. How to re-verify everything

```bash
npx vitest run tests/security            # adversarial + privacy + static checks
PATH=$HOME/.local/bin:$PATH npm run compile:contracts:fast   # after any contract change, then re-run
```

Things the simulator cannot show (must be checked on devnet/Preprod): that the ledger rejects a `receiveShielded` coin the transaction did not actually create; that the Zswap output commitment hides the recipient; R5 and R7; that proofs bind `ownPublicKey()`'s output so a pending claim/refund cannot be redirected (see THREAT_MODEL T-S3).
