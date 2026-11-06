# Offer Files research record (2026-11-06)

Sources read: MIP-0005, MIP-0006 (both `Proposed`), S. Guillemot's "Offer Files" post, EffectStream zswap-da docs + `effectstream/zswap-offerfiles-kernel` and `effectstream/zswap-presale` source (cloned to `~/openpalm-research/`), Midnight State of the Network (June 2026), roadmap, and the **installed** packages in this repo (`@midnight-ntwrk/ledger-v8` 8.1.2, `midnight-js` 4.1.1, `dapp-connector-api` 4.0.1, `wallet-sdk` 1.2.0). Where sources disagree, installed code wins.

## What an offer file is (verified in installed types)

An offer is a **proven, deliberately imbalanced `Transaction`**. Ledger rule: a transaction is valid only if no token nets negative; an offer nets positive on what the maker gives and negative on what the maker wants. Two offers merge by union (`Transaction.merge`), deltas add; when all tokens net ≥ 0 the merged transaction can be balanced for fees and submitted.

| Step | API (ledger-v8 8.1.2 / midnight-js 4.1.1 — all present in `node_modules`) |
|---|---|
| Spend the backing coin | `ZswapLocalState.spend(secretKeys, qualifiedCoin, segment) → [state, UnprovenInput]` |
| Give leg | `ZswapOffer.fromInput(input, color, value)` |
| Want leg (self-addressed) | `createShieldedCoinInfo(wantColor, amount)` → `ZswapOutput.new(coin, segment, coinPublicKey, encPublicKey)` → `ZswapOffer.fromOutput(...)` |
| Change (if coin > give) | another self-addressed `ZswapOutput` of the give colour |
| Assemble | `legs = give.merge(want).merge(change)`; `Transaction.fromParts(networkId, legs)` (guaranteed segment 0 only) |
| Prove | `ProofProvider.proveTx(unproven) → UnboundTransaction` (proof server `:6300`, or `makeWasmProvingService()` from `wallet-sdk-capabilities` — slower, no Docker; unmeasured) |
| Serialize | `proven.serialize()` → canonical bytes |
| Encode (MIP-0005) | `bech32m.encode('swapoffer', toWords(bytes), /*limit*/ false)`; **offerId = sha256(raw bytes)**, never of the string |
| Decode | `Transaction.deserialize('signature','proof','pre-binding', bytes)` (reference code uses `'binding'`; the presale operator round-trips unbound offers with `'pre-binding'` — verify in PoC) |
| Inspect | `tx.imbalances(0)`, `tx.guaranteedOffer.deltas / inputs[i].nullifier / outputs[i].commitment` |
| Browser wallet | `ConnectedAPI.makeIntent(desiredInputs, desiredOutputs, { intentId: 'random', payFees: false }) → { tx: hex }` (dapp-connector-api 4.0.1) |
| Fees | the settler balances the merged proven tx with its own wallet: `wallet.balanceUnboundTransaction(tx, keys, {ttl}) → signRecipe → finalizeRecipe → submitTransaction` (exactly `midnight-examples/private-tip-jar/src/wallet.ts:79`) |

## Same coin, many offers

A spend's `nullifier = H(coin, secretKey)` is in the offer and on chain once spent. Two offers from one coin carry the **same nullifier** → at most one can ever land; the other becomes permanently unfillable, detectable by watching nullifiers. The shared tag makes the offers **correlatable** (same coin ⇒ very likely same user) but reveals neither owner nor contents.

## Expiry

No TTL field on a Zswap offer. Validity ends when (a) any input nullifier lands on chain, or (b) the Merkle root the proof cites leaves the recency window = governance parameter `global_ttl`. Blog (June 2026): Preview still runs the genesis value **1 hour**; the Ledger 9 release raises it to **two weeks**; mainnet follows "in the next protocol upgrade". Intents (unshielded parts) carry `ttl` with `t_block ≤ ttl ≤ t_block + global_ttl`. ⇒ **measure on the target network; never hardcode.**

## Limits

~**18 Zswap offers per transaction** (fee-model `block_usage` ≈ 200 KB/block binds before the 1 MiB hard limit). Sizes: input ≈ 4,934 B, output ≈ 5,136 B; 1-in/1-out proven offer ≈ 10,143 B ≈ 16 k bech32 chars. ⇒ settlement is **batched**; preflight size checks are mandatory.

## Launchpad settlement (verified in `zswap-presale`)

Buyers' offers: give payment token, want self-addressed project token (unminted). Operator builds one contract call `exchange(totalToken, totalPay)` that `kernel.mintShielded(domainSep, totalToken)` (no output — the buyers' self-addressed outputs consume it) and `receiveShielded`s the payment into a contract vault; proves it **alone**, then `Transaction.merge`s the K proven buyer offers in (legal because only one side has a contract call); everything nets to 0 in segment 0; a balancing wallet adds DUST and submits. Token colour is `tokenType(domainSep, contractAddress)`, computable **before** mint with `rawTokenType`. One contract can mint **many colours** (domainSep per campaign) ⇒ a single shared issuer is possible. Presale refund model: holders `cancel` (return project token, get payment back from vault) until the sale locks; authorization by secret commitment, never `ownPublicKey()` (unconstrained witness).

## Publication / discovery (MIP-0006)

Celestia namespace v0 id `mn-swap-v1` (`0x00‖18×00‖6d6e2d737761702d7631`), blob = raw tx bytes, no envelope. Indexer derives gives/wants from `deltas` (delta>0 ⇒ give, <0 ⇒ want), **rejects give-only offers**, watches nullifiers (`consumed`), computes `expiresAt` from root recency, REST `POST/GET /v1/offers`, `/v1/health`, optional `/v1/offers/stream`. EffectStream kernel = Bun + Celestia light node + batcher + validator; its Midnight primitives: `NullifierAndCommitment`, `ZswapRoot`, `UnshieldedSpend/Create`, `TokenMint`.

## Discrepancies logged

* HRP: MIP/EffectStream `swapoffer`; blog shows `zswapoffer1…` → use `swapoffer`.
* "Public fields": blog says only `deltas`; in practice nullifiers, commitments, token types, amounts and structure are public; addresses and coin preimages are not.
* `@effectstream/mip-zswap-offer@0.3.0` targets ledger-v8 (`0.4.0-v9.0` tag = ledger 9) — fine for us.
* Presale pins Compact 0.30.0 (`pragma >= 0.18.0`); we stay on 0.31.1 (Ledger 8).

## Hard dependencies for executing the PoC

Proving (proof server in Docker **or** WASM prover, unmeasured), a node + indexer (local Docker devnet, or public **Preview** `rpc.preview.midnight.network` / `indexer.preview.midnight.network` which needs no Blockfrost key, or Preprod via Blockfrost), funded wallets (Preview faucet → tNIGHT → DUST), and either a Lace wallet (browser) or seed wallets (node). Nothing in this document has been **executed** yet.
