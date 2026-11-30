# OpenPalm

**Private giving. Public proof.** Built on Midnight Network.

OpenPalm is a crowdfunding app where a giver's identity stays private and everything a giver needs to trust the campaign is public. A pledge is a signed, shielded promise that stays in the giver's wallet until the campaign is approved by named reviewers and settled. The same funds can back several campaigns at once; whichever settles first uses them and the other pledges end on their own. Campaign terms, reviewer decisions, settled totals and evidence fingerprints are on chain for anyone to check. No list of donors is ever created, so there is none to leak.

Why it matters: donor lists have been leaked and used against the people on them, and after every disaster copycat appeals collect money nobody can trace. OpenPalm answers both with one design: proof for every cause, privacy where it protects people. The cases behind this are cited on the site at [/why](https://openpalm.vercel.app/why).

## Live

| What | Where |
|---|---|
| App | https://openpalm.vercel.app |
| Network | Midnight Preview test network (Ledger 9) |
| OpenPalmRegistry contract | [`540b9318…9fdf74`](https://preview.midnightexplorer.com/contracts/540b93182cc1540100c99310c7be8b2581795912c230442dc1e9487f589fdf74) |
| tUSD test token contract | [`3ec1f0ad…9bae4a`](https://preview.midnightexplorer.com/contracts/3ec1f0adf6ee48fab491368cecda4ccdd11eaf26351a46db012d685cea9bae4a) |

Three demonstration campaigns are registered on the registry and approved by two of their three reviewers (28 Nov 2026):

| Campaign | Page | Registration transaction |
|---|---|---|
| Footbridge, Trishuli corridor (Nepal) | [open](https://openpalm.vercel.app/campaign/nepal-trishuli-footbridge) | [`c0060851…437619`](https://preview.midnightexplorer.com/tx/c0060851b248dd2ebbb0b3a60ef1af1d932f348af00171367716c0ba10437619) |
| Flood shelter and water supply, Haa (Bhutan) | [open](https://openpalm.vercel.app/campaign/bhutan-haa-shelter-water) | [`c849e475…68486f`](https://preview.midnightexplorer.com/tx/c849e475d132e8f3fcecd345551395736853877f1a3f6e77280a75103768486f) |
| Clean water for displaced families, Aceh (Indonesia) | [open](https://openpalm.vercel.app/campaign/aceh-clean-water) | [`2ce255c1…870322`](https://preview.midnightexplorer.com/tx/2ce255c133bd134127a8c616b526d84a9ac55240f2088c7ffa6bc85c39870322) |

These are demonstrations, not real appeals. The organiser and reviewers are test accounts, and tUSD has no monetary value.

## How judges can test it

Without a wallet:

1. Open a campaign page, for example the [Trishuli footbridge](https://openpalm.vercel.app/campaign/nepal-trishuli-footbridge). It states what the campaign is for, when it ends, how the money reaches the organiser, and lists its on-chain record with explorer links.
2. Open the public record at [/verify](https://openpalm.vercel.app/verify), or a campaign's record directly, for example [/verify/campaign/aaf791f2…](https://openpalm.vercel.app/verify/campaign/aaf791f21c303cd1245e41f841926c0f59fb8efd224bc5073a438bec5549beda). The server reads the registry through the indexer and shows the terms and reviewer decisions it finds there.
3. Follow any transaction link to the Preview explorer and compare it with what the page says.
4. Read [/why](https://openpalm.vercel.app/why) for the problem and the cited cases.

With a wallet (1AM or Lace on the Preview network):

1. Open [/sign-in](https://openpalm.vercel.app/sign-in) and choose a Midnight wallet. Sign-in asks the wallet to sign a one-time message; the server verifies the signature and that the key matches the address.
2. Open a campaign and use the pledge panel.

From the repository: run the test suites (see [Tests](#tests)) and compile the contracts (see [Setup](#setup)).

## Architecture

One shared contract, `OpenPalmRegistry`, holds every campaign. There is no per-campaign escrow contract and no pool of idle deposits. A pledge is a Zswap offer file: a proven, deliberately unbalanced partial transaction that spends one of the giver's shielded coins and addresses the campaign's allocation token back to the giver. It moves nothing until a settlement transaction merges it with the registry's `settle` call.

```mermaid
flowchart LR
  G[Giver wallet] -- "offer file (shielded, proven)" --> S[Offer service + settler]
  S -- "merge K offers + settle()" --> R[(OpenPalmRegistry)]
  R -- "allocation token (private receipt)" --> G
  O[Organiser] -- "registerCampaign / submitEvidence / withdraw" --> R
  V[3 reviewers] -- "attest (approve or reject)" --> R
  R -- "public state via indexer" --> P[Verify pages, anyone]
```

- **Shared pledges.** Two offers that spend the same coin share a nullifier, so the ledger accepts only one of them. A giver can pledge the same funds to several campaigns and only one can settle.
- **Settlement.** The settler merges a batch of offers with one `settle(id, totalAlloc, totalPay)` call. The contract mints the batch's allocation tokens and receives the batch's payment into the campaign's vault. The ledger rejects the merged transaction unless both sides net to zero.
- **Refunds.** Until the target is reached, a giver hands the allocation token back with `cancel` and the vault pays them back at the fixed price.
- **Off chain.** Campaign text, images and evidence files live in Postgres (Supabase) with row-level security. A commitment to the campaign's text and a SHA-256 fingerprint of each evidence file are on chain, so neither can be swapped later.

Measured on real proofs (see `docs/OFFER_FILE_VALIDATION_REPORT.md` and `docs/TECHNICAL_DECISIONS.md`, D16): the in-process WASM prover takes 157 to 293 seconds per offer; a transaction carries at most 65 offers and the engine caps a batch at 48; `Transaction.merge` does not reject two offers that spend one coin, so the settlement engine removes duplicates by nullifier before merging.

More detail: `docs/ARCHITECTURE_MIGRATION.md`, `docs/OFFER_FILES_RESEARCH.md`, `docs/PRIVACY_BOUNDARY.md`, `docs/THREAT_MODEL.md`.

## Midnight integration

Contracts are written in Compact (language 0.28, compiler 0.36.0) in `contracts/`:

| Contract | Purpose |
|---|---|
| `OpenPalmRegistry.compact` | The product: campaigns, settlement, refunds, payout, reviews. |
| `MockShieldedUSD.compact` | tUSD, a shielded test token minted by its own contract. |
| `ShieldGateway.compact` | Wraps a public token (NIGHT, USDM) into a shielded one 1:1 and back, so public money can fund private pledges. Built and tested in the simulator; not deployed. See `docs/FUNDING_TOKENS.md`. |
| `CampaignEscrow.compact` | The earlier one-contract-per-campaign design, kept for reference and its tests. |

### What is public and what is private

OpenPalm uses both halves of Midnight's ledger model on purpose.

| | Where it lives | Who can see it |
|---|---|---|
| Campaign terms: target, price, limits, deadline, fee rate, funding token | Public contract state | Anyone |
| Role keys for the organiser, campaign admin and three reviewers | Public contract state, as **commitments** only | Anyone sees the commitment; nobody sees the secret |
| Role secrets | **Private state** on the role holder's device, supplied to circuits as witnesses (`organizerSecretKey`, `adminSecretKey`, `reviewerSecretKey`) | Only the holder |
| Settled totals, counts, status, fee taken, amount withdrawn | Public contract state | Anyone |
| Reviewer votes and the approve/reject result | Public contract state, keyed by reviewer slot | Anyone |
| Evidence fingerprint (SHA-256) | Public contract state | Anyone |
| Evidence files | Private storage off chain | Reviewers only |
| A giver's coins, pledge and receipt | **Shielded** Zswap coins and offers | Only the giver |
| The campaign vault | A shielded coin held by the contract; its total is tracked in public state | Total is public |

How authorisation works: a role key is `roleKey(role, campaignId, secret)`, a hash computed inside the circuit. The circuit reads the secret from a witness, recomputes the key and compares it with the commitment stored at registration. The secret never leaves the device and is never disclosed. The contract does not use `ownPublicKey()` for authorisation, because that value is an unconstrained witness; payout and refund recipients are explicit circuit arguments instead. Every value that reaches public state passes through an explicit `disclose()`.

What stays out of public state by design: who pledged, how much any one giver pledged within a batch, and which other campaigns the same funds were pledged to.

### Circuits

| Circuit | Who | What it does |
|---|---|---|
| `registerCampaign` | Platform admin | Fixes a campaign's terms, role-key commitments and fee rate; opens the publication review. |
| `settle` | Organiser or admin below the self-serve threshold, anyone above it | Merged with pledge offers: mints allocation tokens, receives payment into the vault, locks the campaign at the target. |
| `cancel` | Any receipt holder | Returns allocation tokens and refunds from the vault while the campaign is open or expired. |
| `withdraw` | Organiser | After the target is reached, pays the vault to a named recipient minus the fee. |
| `withdrawFees` | Platform admin | Pays out collected fees of one token. |
| `suspend` / `resume` | Campaign admin or platform admin | Stops or restarts settlement and payout. Refunds stay open and no admin can move a vault. |
| `expire` | Anyone | After the deadline, marks an unlocked campaign expired. |
| `submitEvidence` | Organiser | Commits an evidence fingerprint for a milestone, or resubmits the publication after a rejection. |
| `attest` | A reviewer | Approves or rejects the current evidence; two of three decide. |

Client and server code for the chain is in `src/lib/midnight/` (contract bindings, offer builder and codec, wallet, indexer reads) and `src/lib/settlement/` (the batching engine). `src/lib/offer-indexer/` tracks each offer's state and whether it is still spendable.

## Tests

```bash
npm test                 # all Vitest suites
npm run test:contract    # contract simulation: registry and escrow circuits, state decoding
npm run test:security    # authorisation, payout and refund rules, privacy checks, static leak scan
npm run test:api         # API routes, row-level security, offer pipeline and state machine
npm run typecheck
```

| Suite | Covers |
|---|---|
| `tests/contract` | Every registry circuit in the Compact simulator: happy paths, failed asserts, accounting after settle, cancel and withdraw. |
| `tests/security` | Wrong-role calls, double votes, over-target settlement, refund and payout edge cases, what a circuit discloses, and a scan for secrets leaking into client bundles or logs. |
| `tests/offers`, `tests/settlement` | Offer file encoding against a real proven fixture, batch building and duplicate removal. |
| `tests/api` | Route validation, authorisation, database policies, the offer state machine and indexer. |
| `tests/devnet`, `tests/e2e` | Acceptance run against a network and browser checks of the public pages. These need a network or a running app and are not part of `npm test`. |

## Setup

Requirements: Node 22 or newer, and the Compact compiler 0.36.0 (`compact update 0.36.0`).

```bash
npm ci
npm run compile:contracts   # OpenPalmRegistry, CampaignEscrow, MockShieldedUSD (use compile:contracts:fast to skip keys)
npm run copy:zk          # copies prover keys to public/zk for the browser
cp .env.example .env.local
npm run dev
```

The compiled contract code is committed under `contracts/managed/*/contract`; prover and verifier keys are not, because of their size, so run the compile step before proving or deploying.

Environment variables (names only; see `.env.example` for notes):

- Network: `NEXT_PUBLIC_MIDNIGHT_NETWORK`, `MIDNIGHT_INDEXER_URL`, `MIDNIGHT_INDEXER_WS_URL`, `PROOF_SERVER_URL`
- Contracts: `OPENPALM_REGISTRY_ADDRESS`, `NEXT_PUBLIC_REGISTRY_ADDRESS`, `NEXT_PUBLIC_TUSD_ADDRESS`
- Terms: `SETTLEMENT_FEE_BPS`, `REQUIRE_PUBLICATION_APPROVAL`, `OFFER_TTL_SECONDS`
- Database: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- Scripts only, never in the browser: `MIDNIGHT_SEED`, `OPENPALM_ADMIN_SECRET`

Deploy and seed scripts are in `scripts/deploy/` and `scripts/db/`. No proof server or Docker is needed: scripts prove in process when `MIDNIGHT_PROVER=wasm` is set.

## Honest status and limits

**State on 30 Nov 2026**

- **Tests:** 824 passing in 34 files (`npm test`); `npm run typecheck` is clean; all four contracts compile on Compact 0.36.0.
- **Registered and approved on chain:** three campaigns (28 Nov), links above.
- **Pledged and settled on chain:** one 100 tUSD coin was pledged to all three campaigns as three proven offers (2.3 to 5.3 minutes of proving each). The Haa campaign's pledge was settled in transaction [`2edcc170…3b0ffc`](https://preview.midnightexplorer.com/tx/2edcc170a80c65ddca8de8c202e3f6fc7476c234679782a42dd329790c3b0ffc) (block 333279). The other two pledges were then marked consumed by the offer service, because their coin's nullifier was spent. The live site reads the settled 100 tUSD from the registry.
- **How that run was made:** by `scripts/poc/07-demo-same-coin-settle.ts` with a server-side wallet, using the same offer service and settlement engine as the site's API routes. Running it end to end exposed five faults in our settlement code, all fixed in this repository.
- **Not yet shown working:** a pledge made in the browser with a 1AM or Lace wallet. The code path exists and is unit tested, but nobody has completed one against Preview. Sign-in with a wallet is likewise untested with a real wallet.
- **Known limit:** on Ledger 9 the engine settles a campaign's first batch only. A second settlement into a campaign that already holds a vault coin is refused with a clear error until that path is built.
- **Not run on chain:** `cancel` (refund) and `withdraw` (payout). Both are covered in the contract simulator only.
- **The offer indexer is not hosted.** It was run by hand for the settlement; the site's health endpoint reports this as "degraded".


- **Test network only.** Everything runs on Midnight's Preview network. No real money moves.
- **tUSD is our own test token.** Private, shared pledges need a shielded token. The stablecoin that is live on Midnight today (bridged USDM) is public, and no shielded stablecoin is live yet, so tUSD stands in. The registry stores the funding token per campaign, and `ShieldGateway` is our route for NIGHT and USDM; it is written and tested but not deployed. Details: [/tokens](https://openpalm.vercel.app/tokens) and `docs/FUNDING_TOKENS.md`.
- **The organiser is paid in full at the target.** Milestone reviews are a public record of whether the work was done. They do not hold money back stage by stage.
- **Proving is slow.** A pledge proof takes minutes with the in-process prover.
- **The settler is trusted for timing, not for funds.** It can delay a settlement. It cannot forge a pledge, redirect funds or learn who gave.
- **Privacy has limits we state.** A lone pledge settled in a batch of one reveals its amount. A giver who publishes their own receipt identifies themselves. The payout recipient named in `withdraw` is public.
- **Organisers are not identity-checked on chain.** The demonstration organiser and reviewers are test accounts.

## Business model

- A 1% settlement fee, taken by the contract when the organiser withdraws and capped at 5% on chain. Givers pay nothing to pledge.
- A verified-organiser plan for associations and small NGOs at $49 to $199 a month (an assumption to test): verified badge, reviewer network, impact reports generated from chain data.
- A pledge rails API for other Midnight apps and existing platforms, charged per settled offer.
- Running cost is low: one web app, one database, one indexer worker and one settler wallet.
- Zero paying customers today. Details and risks are in `docs/BUSINESS_MODEL.md`.

## Roadmap

1. Faster pledge proving in the browser through a wallet or hosted prover.
2. Deploy the gateway for NIGHT and USDM on the test network and fund a campaign through it; take a native shielded stablecoin directly when one is live.
3. Selective-disclosure giving receipts: prove to a tax office that you gave to a registered cause without making the gift public.
4. Organiser verification and a reviewer network with real organisations.
5. An external audit of the registry before any mainnet use.

## Documents

| File | What it covers |
|---|---|
| `docs/PRODUCT_BRIEF.md` | Problem, cited cases, product, personas |
| `docs/USE_CASE_AUDIT.md` | Where privacy matters and where it does not |
| `docs/WAVE3_PROGRESS.md` | What was built during Wave 3 |
| `docs/TECHNICAL_DECISIONS.md` | Decisions with reasons and measurements |
| `docs/THREAT_MODEL.md`, `docs/PRIVACY_BOUNDARY.md` | Threats and what each party can see |
| `docs/FUNDING_TOKENS.md` | Which tokens fit, the gateway contract, exact status |
| `docs/BUSINESS_MODEL.md` | Pricing, sizing, risks |

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`. Third-party code and photo credits are in `THIRD_PARTY_NOTICES.md`.

OpenPalm is an independent project built on Midnight Network. It is not affiliated with or endorsed by the Midnight Foundation.
