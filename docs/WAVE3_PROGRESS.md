# Wave 3 progress (1–30 November 2026)

What changed in OpenPalm during the Wave 3 build period. Every on-chain item is on Midnight's Preview test network and links to the explorer.

## In one paragraph

OpenPalm started the wave as one escrow contract per campaign. After feedback from the Midnight team ("look into offer files to do it without spreading liquidity between contracts") it was rebuilt around Zswap offer files and one shared registry contract. During the wave the stack was upgraded to Ledger 9 when Preview moved, the registry and test token were deployed, three demonstration campaigns were registered and approved on chain, and the site was rebuilt with a proof-first story, Midnight wallet sign-in and detailed campaign pages.

## Timeline

| Date | What |
|---|---|
| 6 Nov | Snapshot of the escrow design (tag `escrow-v1`). Migration plan and offer-file research written (`docs/ARCHITECTURE_MIGRATION.md`, `docs/OFFER_FILES_RESEARCH.md`). |
| 6–17 Nov | `OpenPalmRegistry.compact` written: `registerCampaign`, `settle`, `cancel`, `withdraw`, `withdrawFees`, `suspend`, `resume`, `expire`, `submitEvidence`, `attest`. Role authorisation by secret-key witnesses checked against on-chain commitments. Pledge builder, offer codec, offer service, liveness indexer and settlement engine added. |
| 17 Nov | Offer mechanics measured on real proofs (`docs/OFFER_FILE_VALIDATION_REPORT.md`, decision D16): 157–293 s per offer with the in-process prover; at most 65 offers per transaction; `Transaction.merge` does not remove two offers that spend one coin, so the engine removes duplicates by nullifier. |
| 17 Nov | Preview had moved to Ledger 9, so the stack was upgraded: Midnight.js 5.0.0, ledger-v9, Compact compiler 0.36.0 (language 0.28), contracts recompiled. |
| 17 Nov | tUSD test token deployed: contract [`3ec1f0ad…9bae4a`](https://preview.midnightexplorer.com/contracts/3ec1f0adf6ee48fab491368cecda4ccdd11eaf26351a46db012d685cea9bae4a), tx [`97e32cff…7d2cc9`](https://preview.midnightexplorer.com/tx/97e32cff6bb69d48ef614001868c94045aa29330a2c75cb280bcc73e707d2cc9), block 145037. Two test mints: [`79e016b9…ebc271`](https://preview.midnightexplorer.com/tx/79e016b938ba25ee0100af070bde410c3f554a40afcf435e422f7e06cbebc271) (100 tUSD), [`513f3647…1b7d3b`](https://preview.midnightexplorer.com/tx/513f364766c0516350c6817e5a43ec3f960ebf8aac2fdf75727b35c2f31b7d3b) (500 tUSD). |
| 17 Nov | OpenPalmRegistry deployed: contract [`540b9318…9fdf74`](https://preview.midnightexplorer.com/contracts/540b93182cc1540100c99310c7be8b2581795912c230442dc1e9487f589fdf74), tx [`47904ca2…5eb20f`](https://preview.midnightexplorer.com/tx/47904ca20b6040fcd6040ae67f338f5d17ceb98a249921fc4a53cca7eb5eb20f), block 145252. |
| 17 Nov | Product direction reworked after a use-case audit (`docs/USE_CASE_AUDIT.md`): proof first, privacy where it protects people. Business model written (`docs/BUSINESS_MODEL.md`). |
| 17 Nov | Site rebuilt: scroll-told home page, `/why` with cited cases, campaign, explore and verify pages, motion system, licensed photographs with credits, contract links in the footer. |
| 17–18 Nov | Sign-in with a Midnight wallet (1AM and Lace): wallet discovery, one-time message, server-side signature and address check. |
| 28 Nov | Three demonstration campaigns registered on the registry and approved by two of three reviewers each (table below). |
| 28–30 Nov | Campaign pages extended: purpose, reported facts with sources, when the campaign ends, how the money reaches the organiser, and the campaign's on-chain record. |
| 30 Nov | Audit of how Midnight projects handle stablecoins. Conclusion: the stablecoin live on Midnight (bridged USDM) is a public, unshielded token; shared private pledges need a shielded one; tUSD stays as the stand-in and the registry already takes the funding token per campaign. |

## Campaigns on chain (28 Nov 2026)

| Campaign | Registered | Approval 1 | Approval 2 |
|---|---|---|---|
| Footbridge, Trishuli corridor | [`c0060851…437619`](https://preview.midnightexplorer.com/tx/c0060851b248dd2ebbb0b3a60ef1af1d932f348af00171367716c0ba10437619), block 301891 | [`b6d31355…eab534`](https://preview.midnightexplorer.com/tx/b6d313552cc4d402647e21d64212eae3e318f119a6b6c16609ba81aa93eab534) | [`13fe0e2d…3f6a43`](https://preview.midnightexplorer.com/tx/13fe0e2d6729a1e2410228190922d47991e82100ede5dc9c7233c2d7153f6a43) |
| Flood shelter and water supply, Haa | [`c849e475…68486f`](https://preview.midnightexplorer.com/tx/c849e475d132e8f3fcecd345551395736853877f1a3f6e77280a75103768486f), block 301978 | [`5836673a…ec6bf9`](https://preview.midnightexplorer.com/tx/5836673ae71d50360646f63ba22b9fa01a5f4b793eb2d7470b63a44e7bec6bf9) | [`7cddc1e4…d56815`](https://preview.midnightexplorer.com/tx/7cddc1e437b57d666ad57871bb139211562bec943e4c92a50300ab5feed56815) |
| Clean water for displaced families, Aceh | [`2ce255c1…870322`](https://preview.midnightexplorer.com/tx/2ce255c133bd134127a8c616b526d84a9ac55240f2088c7ffa6bc85c39870322), block 302052 | [`d3d9b8f7…d48d75`](https://preview.midnightexplorer.com/tx/d3d9b8f76ae6cc65846be8d781e8af7e1ec7606f0c9d51eb42823e48b0d48d75) | [`3210e1db…567f2`](https://preview.midnightexplorer.com/tx/3210e1db7f4e6067b196d88e563321e4cbafc362f65a873244d508d6623567f2) |

After registration the setup script reads each campaign's terms back from the registry and compares them field by field with what the app expects before the campaign is shown as live.

## What changed since the previous design

| Before (escrow) | Now (registry and offer files) |
|---|---|
| One contract deployed per campaign | One shared registry for every campaign |
| A contribution moved funds into that campaign's escrow | A pledge is a proven offer; funds stay in the giver's wallet until settlement |
| Funds given to one campaign were unavailable to any other | The same coin can back several campaigns; only one can settle |
| Ledger 8 toolchain | Ledger 9 toolchain, deployed on Preview |

## Not done in this wave

- Mainnet, and any real-money token.
- Organiser identity checks. The demonstration organiser and reviewers are test accounts.
- Paying customers: none.

The current state of pledging from the site, the on-chain settlement run and the test results is recorded in the README under "Honest status and limits".
