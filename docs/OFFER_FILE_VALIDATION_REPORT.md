# Offer File validation report (Agent 1)

Date: 2026-11-17. Machine: macOS (Apple Silicon), Node 22.23.1, no Docker.
Stack under test: `@midnight-ntwrk/ledger-v8` 8.1.2, wallet-sdk 1.2.0, wallet-sdk-capabilities 3.3.1, `@effectstream/mip-zswap-offer` 0.3.0.
Raw results: every script appends its JSON to `scripts/poc/out/results.jsonl`; logs are in `scripts/poc/out/*.log`, proven offers in `scripts/poc/out/*.bin`.

## Headline

| Question | Answer | Evidence |
|---|---|---|
| Can we build, prove, encode and decode a pledge offer without Docker? | **Yes.** The WASM prover works in Node. | Exp 1, 2 (real proofs, `verifyOfferProofs` = true) |
| How long does the WASM prover take? | **157–293 s per offer** on this Mac (1 input + 1–2 outputs). | Exp 1, 2, 3 |
| Does one coin back three campaigns, and do the others die when one settles? | **Yes, at ledger level.** Same nullifier; after the ledger applies one, the others fail with `double-spend attempt with nullifier …`. | Exp 2 (offline `ZswapChainState`) |
| Offers per merged transaction | **65 max** (block_usage bound; ~15.2 KB per 1-in/2-out offer); recommend ≤ 48. Not ~18 as the research doc estimated. | Exp 3A |
| Offer expiry on Preview | `global_ttl` = **1,209,600 s (14 days)**: offers expire 14 days after the Merkle root they cite first appeared. Not 1 hour. | Exp 5 |
| Can a bound (Lace-shaped) offer merge into an unbound settle transaction? | **No.** `Both transactions need to be of the same type.` Bound⊕bound and unbound⊕unbound both work. | Exp 3b |
| Merged real-proof swap valid apart from fees? | **Yes.** Only the DUST fee is missing (−1 DUST), which the settler adds. | Exp 3C |
| Did anything run on chain? | **No.** See blockers. | — |

## Blockers (on-chain work is NOT RUN)

1. **Preview moved to Ledger 9 after 6 Nov.** Measured 17 Nov:
   * node `midnight_ledgerVersion` = `1.0.1` (was `=8.1.3` on 6 Nov), runtime `specVersion` / indexer `protocolVersion` = 2001100 (was 1000300).
   * Indexer serves `midnight:ledger-parameters[v8]` (ledger-v8 8.1.2 expects `[v5]`) and ledger events `midnight:event[v14]`.
   * Result: our wallet (`wallet-sdk` 1.2.0) cannot sync Preview. It fails with `Wallet.Sync` ParseError on the first `DustInitialUtxo` event (2,196 repeats before I stopped it; trimmed log in `scripts/poc/out/00-sync.log`). Transactions serialized by ledger-v8 (`midnight:transaction[v9]`) are very likely rejected too; this was not tested because nothing can be balanced without a synced wallet.
   * npm has `@midnight-ntwrk/ledger-v9` 1.0.0–1.0.2 and `@effectstream/mip-zswap-offer@0.4.0` (dist-tag `ledger-v9`). This is decision **D1's revisit trigger**.
2. **Wallet unfunded.** The Preview faucet is behind Cloudflare Turnstile (`POST /api/drips` with header `X-Captcha-Token`; a dummy token returns 403). It cannot be requested from a script.
3. **Preprod:** `BLOCKFROST_PROJECT_ID` is empty in `.env.local`, so it is untested (Blockfrost returns 403 without a token).
4. **Registry:** `OPENPALM_REGISTRY_ADDRESS` is blank (not deployed). Deploying needs blockers 1 and 2 fixed first.

## Wallet (Exp 0)

`npx tsx scripts/poc/00-wallet.ts`. The seed was generated into `.env.local` `MIDNIGHT_SEED` (mode 600, gitignored, never printed).

* Unshielded (fund this with tNIGHT): `mn_addr_preview1lqhxcnxm88ndyfsjn357g7kz3te4y5y3atfxkqn9aeshuurlnkusxyg679`
* Shielded: `mn_shield-addr_preview1mk22lsn7j642sxt8q5un7qcen72s2d2hqtp3a8urve3sn93g35aymq232hyh4t4jf8ljqhahdlsn0v2srwvd9g50lmy3qpazlzxh8csrhsqpw`
* Faucet: https://midnight-tmnight-preview.nethermind.dev/ (in a browser)
* `--sync` (balances, DUST registration): **NOT RUN to completion** because of blocker 1. Funding is useless until the stack can sync Ledger 9.

## Prover (D3): `makeWasmProvingService()` in Node

* **It loads and works in Node** via `web-worker` + `zkir-v2` WASM. No Docker, no proof server.
* **Parameters:** there is no `MIDNIGHT_PARAM_SOURCE`. The SDK's default key-material provider downloads the zswap `spend` / `output` / `sign` prover keys, verifier keys and bzkir, plus the BLS SRS `bls_midnight_2p<k>`, from `midnight-s3-fileshare-dev-eu-west-1.s3.eu-west-1.amazonaws.com` (path version `9`). It caches them in memory for the process lifetime only; every new process downloads again.
* **Measured timings:**

| Offer | Bytes proven | Cold (incl. downloads) | Warm |
|---|---|---|---|
| 1 input / 2 outputs (with change) | 15,472 | 293.4 s (208.3 s in an earlier isolated run) | 203.7 s |
| 1 input / 1 output (exact coin) ×3 | 10,320–10,321 | 156.7 s | 174.3 s, 158.2 s |

  The 293 s run overlapped a CPU-heavy wallet sync. Warm proving is not much faster than cold, so the cost is the proving itself (each prove spawns a fresh worker), not the downloads.
* **Verdict for D3:** usable for scripts and the settler, at roughly 3 minutes per offer. It is too slow for anything interactive. In the browser, Lace proves.
* **Contract circuits** (e.g. registry `settle`): `src/lib/midnight/offers/prover.ts` serves the keys from `contracts/managed/<Contract>/{keys,zkir}` and falls back to S3 for native circuits. **Not executed**: there is no deployed registry to build a call against.

## Exp 1: build, prove, encode, decode

`npx tsx scripts/poc/01-build-offer.ts`. Network id `preview`, not submitted.

* Coin source: **synthetic** (a coin inserted into a local Zswap state). The proof is real, but the cited Merkle root is a local root, so this offer can never land on chain (Exp 5 reports it as INVALID / ROOT_UNKNOWN).
* offerId `0a7cfda68292535d8f4e5283022a12377c04d993a1ffeed98f425baf4e5c8fd7`
* Sizes: unproven 2,414 B; proven 15,472 B; bech32 24,772 chars.
* Timings: build 151 ms, prove 293.4 s cold / 203.7 s warm, decode 70 ms, `verifyOfferProofs` 392 ms.
* All asserts passed: proven-unbound stage; one input; give leg = 100 tUSD; want leg = 100 allocation units; two output commitments; offerId = sha256(raw bytes); id and string stable across re-encode; proofs verify.
* The bytes became the unit-test fixture `tests/offers/fixtures/wasm-proven-offer.bin`.

## Exp 2: one coin, three campaigns

`npx tsx scripts/poc/02-same-coin-three-offers.ts`. Real WASM proofs.

* Offers: bridge `dc7fd357…c4bf`, clinic `e6517d03…ee95`, school `17d6db36…7b29`. All 10,320–10,321 B, proved in 156.7 s / 174.3 s / 158.2 s.
* All three share nullifier `c6c25b67e313e6bf81d0b98ce0d8996e95f409cccc604ed48d52378c8affe05e`. All decode two-sided, wants differ, ids distinct, proofs verify.
* **Part 2, ledger-level and offline:** a `ZswapChainState` containing the coin accepts the clinic offer. On the resulting state, bridge and school are rejected with `double-spend attempt with nullifier Nullifier(c6c25b67…)`. Bridge alone was valid before the clinic offer landed. The status machine `CONSUMED` therefore maps exactly to a ledger rejection.
* **Part 3, on chain** (settle B via the registry, then watch A and C flip to CONSUMED): **NOT RUN** (blockers 1–4).

## Exp 3: merge, settle, limits, negatives

`npx tsx scripts/poc/03-merge-and-settle.ts`

### 3A. Offers per merged transaction

Method: K pledge offers (1 input + 2 outputs each, distinct coins) folded into one segment-0 offer, then `mockProve()`. The ledger documents `mockProve` as accurate for fee and size purposes; the real 1-in/2-out proof was 15,472 B vs 15,477 B mocked. Each K is measured with `tx.cost(params)`, `params.normalizeFullness(cost)` and `tx.fees(params)`.

Parameters: the live Preview blob is Ledger-9 format, which ledger-v8 cannot decode. So the run used the last Ledger-8 Preview parameters (block 1043071, 2026-09-27; `scripts/poc/preview-ledger8-params.hex`). Their block limits match the live blob's byte layout: `block_usage` 1,000,000, `transaction_byte_limit` 1,048,576, read/compute 2 s, `bytes_written` 50,000.

| K offers | Bytes | Fits 1 MiB tx limit | block_usage (normalized) | compute_time | `fees()` |
|---|---|---|---|---|---|
| 1 | 15,477 | yes | 0.0154 | 0.0033 | ok |
| 8 | 122,088 | yes | 0.1220 | 0.0247 | ok |
| 16 | 243,964 | yes | 0.2439 | 0.0492 | ok |
| 32 | 487,743 | yes | 0.4877 | 0.0982 | ok |
| 48 | 731,521 | yes | 0.7315 | 0.1472 | ok |
| 64 | 975,299 | yes | 0.9752 | 0.1962 | ok |
| **65** | **990,564** | yes | **0.9905** | 0.1993 | ok |
| 66 | 1,005,838 | yes | **exceeded block limits** | — | throws `exceeded block limit in transaction fee computation` |
| 68 | 1,036,296 | yes | exceeded | — | throws |
| 69 | 1,051,525 | **no** | exceeded | — | throws |

**Result: at most 65 pledge offers (1 input + 2 outputs) fit in one transaction, and `block_usage` is the binding dimension.** That limit is 1,000,000 and tracks serialized bytes almost 1:1 (~15.2 KB per offer). The 1 MiB byte limit would allow 68. Read/compute time stay under 20%. A single transaction that fills the whole block is the limit, not a safe batch size. For the settlement engine, **recommend N ≤ 48 (~75% of a block)** with a byte preflight (`tx.cost` + `normalizeFullness` before submit).

**Remove from that budget:** the registry `settle` call, the settler's DUST spend and the counter-outputs. These are not measured (no deployed registry). A 1-in/1-out offer (exact coin) is ~33% smaller (10,320 B), so the count rises if givers pledge exact coins.

### 3B. Negative cases (ledger-checked)

| Case | Result |
|---|---|
| Correct complementary side (counterparty gives 10 BRIDGE, wants 100 tUSD) | segment-0 imbalances `[]`: nets to zero |
| Wrong amount (counterparty gives 9) | imbalance `BRIDGE:-1`: does not net; a settler preflight must refuse |
| Wrong colour (counterparty gives CLINIC) | imbalances `BRIDGE:-10, CLINIC:+10`: does not net |
| Duplicate backing coin (two offers, same coin) | `ZswapOffer.merge` and `Transaction.merge` both **ACCEPT** it (the `.d.ts` says merge throws on shared coins; it does not). With mock proofs, `wellFormed` stops at proof verification first. The chain rejects it on apply (`double-spend attempt`, Exp 2). **The settlement engine must dedupe nullifiers itself.** |
| Tampered proof (1 byte flipped in a real offer) | rejected (unit test `a REAL proven offer with one flipped byte fails decode or verification`) |

### 3C. Real-proof merge (2 givers + complementary side)

Two pledges from two givers (100 tUSD → 10 BRIDGE each) and a counterparty offer (20 BRIDGE → 200 tUSD) were proved with WASM in 168.7 / 139.7 / 142.1 s. The pledges were decoded from bytes like a settler would receive them (offerIds `a3a0630a…1cbd`, `7b80f016…67d9`) and merged in 29 ms into 35,549 B.

* All tokens net to zero in segment 0, and proofs still verify after the merge (547 ms).
* `wellFormed` **with** balancing fails only on `invalid balance -1 for token Dust in segment 0`. That is exactly the fee the settler's wallet adds (`balanceUnboundTransaction → signRecipe → finalizeRecipe`). Everything else about the merged swap is valid.

**Settle on chain: NOT RUN** (blockers 1–4).

### 3b. Bound vs unbound (lead question)

`npx tsx scripts/poc/03b-bound-vs-unbound.ts`. Two **real** WASM-proven offers on different coins (Exp 1 fixture and Exp 2 bridge); the bound version comes from `Transaction.bind()`.

| Merge | Result |
|---|---|
| unbound ⊕ unbound (what `executeBatch` does) | merged → proven-unbound, 25,697 B, `wellFormed` (proofs + signatures, no balancing) ACCEPTED, `bind()` afterwards ok |
| unbound ⊕ bound | **refused: `Both transactions need to be of the same type.`** |
| bound ⊕ unbound | **refused**, same error |
| bound ⊕ bound | merged → proven-bound, 25,702 B, `wellFormed` ACCEPTED |

* Binding changes the bytes, so a bound offer's **offerId differs** from its unbound form. The id is per serialized stage, not per pledge.
* **Answer:** a bound offer from `makeIntent` cannot be merged into an unbound settle transaction. If Lace returns bound offers, the settler must `bind()` its proven settle transaction first, merge bound⊕bound, and balance with `balanceFinalizedTransaction` (wallet-sdk) / `balanceSealedTransaction` (connector), which add fees in a separate intent.
* **Not measured:** what Lace's `makeIntent(…, {payFees:false})` actually returns (bound or unbound), and whether a bound contract-call transaction balances correctly. Both need Lace on a network our stack can sync. `decodeOffer` and the service codec accept both stages and report `markers.binding`.

## Exp 4: multi-colour registry

Owned by Agent 2; not part of this report.

## Exp 5: liveness and expiry

`npx tsx scripts/poc/05-liveness-ttl.ts`, live Preview, read-only.

* **`global_ttl` = 1,209,600 s (14 days).** The live parameters (`ledger-parameters[v8]`) cannot be decoded by ledger-v8. The value was read as the u64 immediately before the 44-byte sequence that follows `global_ttl` in the decoded Ledger-8 layout. That sequence is present unchanged in the live blob, which adds 16 trailing bytes (new Ledger-9 fields). The same value decodes cleanly from the Ledger-8 snapshot and decoded from live Preview on 6 Nov. Re-read it with a Ledger-9 decoder once D1 is revisited. Agent 3's `measureGlobalTtl()` deserializes with ledger-v8 and **will fail on today's Preview**.
* **Root retention mechanics (offline):** a standalone `ZswapChainState` accepts a spend citing an old root at +3,600 s and rejects it at +3,601 s (`use of unknown coin tree root`). That is exactly `LedgerParameters.initialParameters()` `global_ttl` = 3,600. Past roots are keyed by block-time second. On chain the live `global_ttl` applies.
* **Root recency on Preview:** tip 144,470 (02:29:54Z). Root `73261a25…ff967` first appeared at block 144,459 (02:28:48Z); 4 distinct roots in the last 301 blocks. An offer citing it expires **2026-12-01T02:28:48Z** (first-seen + global_ttl). Indexer roots are 33 bytes with prefix `0x73`, the same shape `extractInputRoot` returns from an offer's input.
* **Our synthetic offer:** root not on chain → INVALID / ROOT_UNKNOWN (correct).
* **CONSUMED detection** (indexer subscription `shieldedNullifierTransactions(nullifierPrefixes, fromBlock:0, toBlock:tip)` over `graphql-transport-ws`):
  * A real spent nullifier `ab49e4f7…95ae` → CONSUMED, spending tx `773e496564d87855e1f9e09631c7854cf4678e0c74f8377845630086ec59747d`, block 83,939.
  * Our offer's nullifier → not spent, lookup ~1.0 s.
* **Own spend → CONSUMED on chain:** NOT RUN (blockers 1–2).

## Exp 6-lite: publication round trip

`npx tsx scripts/poc/06-publish-roundtrip.ts`

* The raw-bytes blob (MIP-0006: no envelope) was written to `scripts/poc/out/06-blob-0a7cfda68292535d.bin` and read back.
* sha256(blob) = offerId. The id is identical from blob, from bech32, and from Agent 3's `localOfferCodec`. Legs match, markers are `signature/proof/pre-binding`, and the service's `verifyProofs` is true.
* `POST /v1/offers` → `GET /v1/offers/[id]`: **NOT RUN.** No server was running, and the store is the shared Supabase project, so the PoC does not write to it uninvited. Run with `OFFERS_API_URL=http://localhost:3000`.
* Celestia: deferred (D7).

## Codec facts verified (ledger-v8 8.1.2)

* Serialized tx header `midnight:transaction[v9](<sig>,<proof>,<binding>):` names the stage:

| Stage | Header | Markers |
|---|---|---|
| Unproven | `signature[v1],proof-preimage,embedded-fr[v1]` | `signature/pre-proof/pre-binding` |
| **Proven unbound (what `prove` yields)** | `signature[v1],proof,embedded-fr[v1]` | `signature/proof/pre-binding` |
| Proven bound (`bind()`, `mockProve()`, MIP reference) | `signature[v1],proof,pedersen-schnorr[v1]` | `signature/proof/binding` |
| Proof-erased | `signature[v1],(),pedersen[v1]` | `signature/no-proof/no-binding` |

  `Transaction.deserialize` only accepts the exact markers. **The MIP reference `OfferFiles.fromBech32` (hard-coded `binding`) rejects every offer `proveTx` produces**, and the presale's hard-coded `pre-binding` rejects bound ones. `codec.ts` reads the header and supports all four stages.
* Network id: a SCALE-compact length-prefixed ASCII string ~34 bytes before the end (`0x1c "preview"`, `0x28 "undeployed"`). `wellFormed` cannot be used to probe it: **it verifies Zswap proofs even with `verifyNativeProofs = false`** (mock proofs fail with `Invalid proof -- while verifying Zswap proof`).
* `wellFormed` with proofs on **passes an unproven transaction** (nothing to verify yet). The proven check must come from the header (`isProvenShielded`).
* `ZswapLocalState.spend` does not mutate the receiver, so one coin can back any number of offers. The nullifier is a function of the coin and key only.

## Discrepancies with `docs/OFFER_FILES_RESEARCH.md`

1. Preview `global_ttl` is **14 days**, not "1 hour on Preview" (1 hour is `initialParameters()`).
2. Offers per transaction: **65 max (block_usage)**, not ~18. A 1-in/2-out proven offer is 15.5 KB and a 1-in/1-out is 10.3 KB (doc: ~10.1 KB for 1-in/1-out, correct).
3. bech32 for a 1-in/2-out offer is 24.8 k chars (doc: ~16 k for 1-in/1-out, consistent).
4. Decode markers: the doc recommends `pre-binding`. Correct for `proveTx` output, but a codec must read the header to also accept bound offers.
5. `Transaction.merge` does **not** throw on shared coins, contrary to its `.d.ts`.
6. Preview is now Ledger 9 (doc and D1 assumed Ledger 8).

## Tests

* `npx vitest run tests/offers`: **27 passed / 27** (25 synthetic + 2 on the real WASM-proven fixture) on 4 runs. One extra run executed concurrently with a full `tsc` had 1 failure whose cause was not captured (suspected the 60 s timeout under CPU load); three reruns right after were 27/27.
* Full `npx vitest run`: **716 passed / 716, 28 files.**
* `npx tsc --noEmit -p .`: clean for all files I touched.
