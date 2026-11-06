# Technical decisions (lead-owned; append, don't rewrite)

| # | Decision | Why | Revisit if |
|---|---|---|---|
| D1 | Keep Compact 0.31.1 / Ledger 8 / Midnight.js 4.1.1 / ledger-v8 8.1.2 | public networks run Ledger 8; `@effectstream/mip-zswap-offer@0.3.0` targets ledger-v8 | Preprod moves to Ledger 9 before 16 Nov |
| D2 | PoC network = **Preview** first (public RPC/indexer, faucet, no Blockfrost), then Preprod via Blockfrost for submission; local Docker devnet when Docker exists | Preprod/Mainnet Midnight-hosted endpoints retired 9 Oct; no Docker on this machine | owner supplies Docker or a remote proof server |
| D3 | Proving: proof server when reachable; **measure `makeWasmProvingService()`** (wallet-sdk-capabilities) as a Docker-free fallback for node scripts | removes the single hard blocker if it works | WASM proving fails or takes >10 min/offer |
| D4 | One shared `OpenPalmRegistry` contract issues every campaign's allocation token (`tokenType(campaignDomain(id), registryAddr)`) — Option A | `kernel.mintShielded(domainSep, amount)` takes the domain per call, so one contract mints many colours; colour is computable before mint; no per-campaign deploy | ledger forbids a contract minting multiple domains (PoC Experiment 4 tests this) |
| D5 | Settlement = presale pattern: one proven `settle` call merged with ≤ N proven pledge offers, balanced for DUST by the settler's wallet, N measured by preflight size | verified in `zswap-presale` against ledger-v8 | measured N < 3 on target network |
| D6 | "Tickets" = the allocation tokens themselves: settle in threshold batches; **`cancel`** (return tokens, get payment back from the campaign vault) is allowed until the campaign locks at target; after lock organizer withdraws | validated refund design from presale; no separate ticket asset, no double-redemption surface | brief's reviewers require a distinct ticket asset |
| D7 | Shared discovery = our MIP-0006-shaped service (`POST/GET /v1/offers`, raw bytes canonical, namespace id `mn-swap-v1` recorded on every row); Celestia publication via adapter behind `OFFER_DA=celestia` only if a light node/TIA is available by Phase 3 | ships the shared-layer property now; Celestia needs infra we don't have | owner provides a Celestia light node or hosted RPC |
| D8 | Funding asset = tUSD (`MockShieldedUSD`, 6 decimals, test only); allocation asset per campaign ("OP-<slug>", integer units) | existing faucet works; reward asset must be two-sided per MIP-0006 | — |
| D9 | Offer expiry computed from chain: root recency vs `global_ttl` (measured) and nullifier watch; UI shows measured value | no hardcoded TTL rule | — |
| D10 | Milestones + 2-of-3 = attestations only; UI never claims escrow | Offer Files are not escrow | a validated custody mechanism is built later |
| D11 | Contributor identity: never a public profile; pledge receipts stay in the device vault; no backing-coin secret ever leaves the wallet | same boundary as v1 | — |
| D12 | tUSD decimals 6; amounts as bigint / decimal strings everywhere | unchanged | — |
