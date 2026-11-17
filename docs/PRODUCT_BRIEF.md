# OpenPalm product brief (hackathon build, v3)

**Written 2026-11-16 by the lead, as product manager. v3 reframes the use case globally. Architecture lives in ARCHITECTURE_MIGRATION.md.**

Tagline: **Private giving. Public proof.**

Positioning (after USE_CASE_AUDIT.md): **Proof for every cause. Privacy where it protects people.** For mainstream relief the reasons are proof, scam resistance and shared liquidity; privacy is default and costless. Privacy is essential for donors to dangerous causes and for sensitive beneficiaries (reviewer-only evidence).

## 1. The decision we are building on

Feedback from the Midnight team (Jay Albert, Midnight Network, DM with the owner):

1. Credential verification "has been done a million times". **Crowdfunding is more interesting.** → We build crowdfunding only.
2. "Look into offer files to do it **without spreading liquidity between contracts**." → Done: the funding model is Zswap Offer Files (MIP-0005/0006), one shared registry, no per-campaign escrow.
3. On ZK-KYC for causes: "most people who do that work don't have a problem publicising what they do, so the privacy angle may not be that important." → We **do not** build ZK-KYC for organisers. Organiser verification is **public** (named reviewers, public attestations). Privacy is spent where it is wanted: on the **giver**.

Givers are private, causes and outcomes are public. That is the product and the tagline.

## 2. The problem, globally

Crowdfunding is now how the world responds to crises, and it is built on trust in a platform rather than on proof.

- **Scale.** GoFundMe alone has moved more than $40 billion since 2010; in 2025 it took 47 million donations to individuals and 32 million to nonprofits, and raised $330 million for natural-disaster relief in a single year. The fastest-growing need categories in 2025 were charity, monthly bills and food. ([GoFundMe 2025 Year in Help](https://www.gofundme.com/c/newsroom/2025-year-in-help-report), [KTVU](https://www.ktvu.com/news/gofundme-report-2025))
- **Diaspora money dwarfs aid.** Remittances to developing countries reached roughly $685 billion in 2024, up 240 percent since 2005 and larger than foreign direct investment, and they held up through every crisis. When a disaster hits, this is the money that moves first. ([Business Today / World Bank](https://www.businesstoday.in/world/story/fdi-drops-to-1-trillion-remittances-rise-240-world-bank-flags-global-shift-where-india-stands-555423-2026-09-15), [UN DESA](https://policy.desa.un.org/publications/world-economic-situation-and-prospects-november-2025-briefing-no-196))
- **Institutional relief is slow.** The UN Loss and Damage fund has $820 million pledged, had approved no projects by September 2026, and caps grants at $20 million against requests near $3 billion. Individuals outpace institutions by months. ([Climate Home](https://www.climatechangenews.com/2026/09/22/as-loss-and-damage-fund-stalls-nepal-crowdfunds-flood-relief/))
- **Fraud follows every disaster.** The FBI's IC3 logged about 4,500 fraudulent-charity, crowdfunding and disaster-relief complaints in 2024 with roughly $96 million lost; the FTC warns of copycat charities and sites after each emergency; the BBB reports crowdfunding fraud attempts in the millions. Scammers copy official logos and publish fake QR codes within days. ([IC3 PSA](https://www.ic3.gov/PSA/2025/PSA250116), [Fox News / FTC](https://www.foxnews.com/tech/how-hurricane-charity-scams-target-you-before-storms-hit), [BBB via KOMO](https://komonews.com/news/consumer/bbb-locally-seeing-a-big-surge-in-complaints-about-people-donating-to-fake-charities-particularly-using-legitimate-platforms-like-go-fund-mebut-then-just-raising-money))
- **Platforms cannot give privacy or proof.** GoFundMe lets a donor hide their name from the page, but "you can't make an entirely anonymous donation": the organiser and beneficiary see your name and often your email. Private or protected pages hide totals entirely. In October 2025 the platform auto-created 1.4 million unauthorised nonprofit pages and reversed after backlash. ([GoFundMe help](https://support.gofundme.com/hc/en-us/articles/203687114), [Momentive](https://momentivesoftware.com/blog/gofundme-nonprofit-scandal/))
- **Some givers are at risk for giving.** Refugee-aid and human-rights groups abroad report retaliation against donors from home governments; donor doxxing and surveillance are documented from both the privacy and the blockchain-analytics side. ([CoinDesk via Yahoo](https://malaysia.news.yahoo.com/russian-activists-turn-crypto-donations-185818212.html), [Open Dialogue Foundation](https://en.odfoundation.eu/projects-and-campaigns/combating-financial-exclusion-and-work-of-btc-coalition/), [Elliptic](https://www.elliptic.co/corpus/gen-3739/people-s-movement-against-nuclear-energy/illicit-crypto-donation-channels-and-financial-transparency-challenges-in-the-people-s-movement-against-nuclear-energy.html))

The pattern is the same everywhere: money is fast and generous, totals are asserted rather than proven, the same cause gets dozens of competing appeals, money gets stranded in appeals that never pay out, scams collect, and the giver has no privacy from the organiser.

### Case studies (any of these can be the demo story)

| Where | What happened | What OpenPalm changes |
|---|---|---|
| **Los Angeles fires, Jan 2025** | Local press and the BBB warned of fake GoFundMes within days; donors had no way to tell copies from originals. | Nothing settles until named reviewers attest and the target is met; a copycat cannot collect. |
| **Nepal floods, Aug 2026** | ~$90M donated in weeks, scams with copied government logos and fake QR codes, diaspora appeals fragmented across the UK, UAE, US and Africa. ([Kathmandu Post](https://kathmandupost.com/money/2026/08/28/how-nepal-is-mobilising-funds-in-flood-response), [Everhem](https://development.everhem.com/nepal-flood-relief-fund-racked-billions-fast)) | One pledge backs several local efforts; liquidity is shared, not split. |
| **Nepal protest victims, 2025** | 107 fundraisers for one cause, 50 raised nothing, accounts opened in victims' names without consent, totals hidden, two months later victims had received nothing; the ministry had "limited information". ([Kathmandu Post via ANN](https://asianews.network/?p=238548)) | Totals are read from chain by anyone; stranded pledges die on their own; organisers are named and attested. |
| **Exile and activist aid (Russia/Ukraine, Central Asia)** | Donors fear retaliation; crypto helps but public ledgers expose them. | Shielded giver, public outcome. |

The owner's direct experience in Nepal flood relief is why we know the failure modes first-hand; it is one case study, not the product.

## 3. What OpenPalm is

Shared, private, provable pledge infrastructure for causes, with a relief and cause-funding app on top.

- **A pledge is an Offer File, not a transfer.** The giver signs a proven, imbalanced transaction: give tUSD, want the campaign's allocation token sent to themselves. Money **stays in the giver's wallet** until the campaign settles. The chain sees a shielded coin, not a person. The giver pays no DUST.
- **One pledge can back several causes.** The same coin can be offered to a bridge, a clinic and a school in three countries. Whichever settles first consumes it; the other pledges die automatically, with no refund step. Liquidity is **shared**, never split or stranded.
- **Nothing moves until it is earned.** Settlement requires the target and public reviewer attestations. A scam page cannot collect: there is nothing to collect until named people have signed and the goal is real.
- **Settlement is public and provable.** The registry mints allocation tokens and takes the pledged tUSD into the campaign vault in one atomic transaction. Totals on public pages are **read from the chain**, not asserted by us.
- **Causes are verified in public.** Organisers are named. Three reviewers attest to the campaign and to each milestone's evidence. Attestations and evidence hashes are on chain. Anyone can open `/verify/campaign/<id>` with no wallet and no account.
- **Cancel until lock.** A giver can return allocation tokens for their tUSD until the campaign locks at target. After lock the organiser withdraws; milestones are public accountability, not custody.
- **Shared discovery.** Offers publish to one MIP-0006-shaped service across all campaigns, so overlap is visible and honest: gross pledged, unique backing, overlapping, settled.

Midnight is the technology. The brand carries no Midnight marks (BRAND.md).

## 4. Who it is for

| Persona | Need | What they see |
|---|---|---|
| **Giver** (diaspora worker, activist supporter, ordinary donor anywhere) | Back several efforts with one amount, stay unnamed, know the money landed | Pledge panel, My pledges (device-local receipts), status LIVE / SETTLED / CONSUMED |
| **Organiser** (community group, mutual-aid collective, local NGO) | Raise without a bank-letter bureaucracy, prove they are real, show progress | Create wizard with AI help, evidence upload, settle button, withdraw after lock |
| **Reviewer** (NGO staff, journalist, local official, auditor) | Put their name on a cause and on each milestone, nothing else | Review queue, approve/reject without needing DUST |
| **Public verifier** (press, regulator, another donor group) | Check totals and disbursement without trusting the platform | `/verify/*` pages: chain-derived figures, attestations, tx references |

## 5. Why it matters for the Midnight ecosystem

- **First non-DEX use of Offer Files.** Everything public so far is swaps and dark pools. Non-exclusive pledges are a new primitive on the same files, built on the Midnight team's own suggestion.
- **"Rational privacy" in one screen:** shielded giver, public outcome.
- **Shared liquidity across many campaigns from one contract**, with per-campaign colours minted by one registry.
- A reusable **MIP-0006 offer service** with a liveness monitor that any other Midnight app can run, plus published findings on offer-file limits for the MIP discussion.
- A documented global problem measured in billions, not an invented one.

## 6. Competitive frame

| | Giver private from organiser | Totals verifiable by anyone | One pledge, many causes | Scam cannot collect | Verified causes & milestones |
|---|---|---|---|---|---|
| GoFundMe / JustGiving | no | no | no | no (refund after the fact) | light |
| Giveth / Gitcoin / Juicebox | no (public ledger) | yes | no | no | varies |
| Direct Zcash/Monero donations | yes | no | no | no | no |
| Bank / QR appeals (government funds) | no | no | no | no | n/a |
| **OpenPalm** | **yes** | **yes** | **yes** | **yes** | **yes (public reviewers)** |

## 7. The three-minute demo (what judges see)

1. Organiser creates "Footbridge, Trishuli ward 4"; a second organiser creates "Clinic generator, Sindh"; a third "School roof, Hatay". AI copilot drafts budgets and flags risks. Reviewers attest publication.
2. A giver connects a wallet and pledges 100 tUSD to all three with the **same coin**. The shared offer board shows three LIVE offers and labels the overlap honestly. The giver paid no fee.
3. The footbridge reaches target. Organiser settles: one transaction mints allocation tokens and moves tUSD into the vault. The other two pledges flip to CONSUMED on their own.
4. `/verify/campaign/<bridge>` shows settled total, pledge count, reviewer attestations and the settlement tx, read from the Midnight indexer. The giver appears nowhere.

## 8. Success criteria for the hackathon build

- Experiments 1–6 in `docs/OFFER_FILE_VALIDATION_REPORT.md` executed on Preview with real proofs.
- At least one campaign settled on Preview from real offer files, with the tx hash on its verify page.
- One coin offered to three campaigns; one settles; the other two show CONSUMED within one liveness cycle.
- All figures on public pages come from chain or the offer service; none typed in.
- Brand applied per BRAND.md; no "escrow" wording anywhere; no Midnight marks.

## 9. Non-goals and honest limits

- Not escrow and never described as such. Milestones are attestations.
- No ZK-KYC of organisers (per Midnight feedback). Organiser identity is public and reviewer-attested.
- Test asset only (tUSD, 6 decimals). No fiat rails. It sits beside bank and platform channels for direct, verifiable giving; it does not replace them.
- Offer expiry is measured from chain state, never a hardcoded TTL.
- Giver privacy is at the chain and platform level; a giver who publishes their own receipt de-anonymises themselves. Lone offers are timing-linkable.
- The settler can delay settlement; it cannot forge pledges or read givers.
- Preview testnet only; not audited.

## 10. Copy guide for product surfaces (plain words)

- Hero: **Back the causes you trust. Stay unnamed. Prove it happened.**
- Sub: "Your money stays with you until the cause is verified and funded."
- Pledge panel: "Your money stays in your wallet until this campaign is funded. Spend it elsewhere and this pledge ends on its own."
- Overlap label: "Also pledged to 2 other campaigns with the same funds."
- Verify page header: "Everything on this page is read from the chain."
- Never: "escrow", "locked in a smart contract", "100% secure", "faucetable".

## 11. Grant strategy (after reading the Wave 3 board)

Read of the board: 239 submissions, 0 USDT granted so far, the top two Wave 2 scores tied at 20 points (Tell, Equilux). The rubric has six dimensions: Engineering, Product, QA (15%), UX, Communication, Business. Reviewer comments that recur: "deploy to testnet and put the address in the README", "commercial relevance even if the numbers are small", "who would pay", "state the delta", "consider the technical fellowship". Projects that score well all have real transactions with block numbers, wallet-less participation, a public verify page, honest-limits sections, tests in the hundreds, a deck and a video, and some evidence of talking to real users.

What we do:

1. **Two-layer positioning.** Layer 1: *OpenPalm Offers*, reusable pledge infrastructure for Midnight (offer-file pledge builder, MIP-0006 offer service with liveness monitor, settlement engine, registry contract). Layer 2: the cause-funding app as its first consumer. Publish the offer-file findings (N offers per tx, expiry behaviour, same-coin semantics) as a MIP discussion post and link it in the submission.
2. **Anti-scam is the headline, global fraud numbers are the evidence.** "A copycat appeal cannot collect here: nothing moves until named reviewers attest and the target is met, and the giver can spend the money elsewhere at any time."
3. **Givers never need DUST; reviewers and verifiers never need a wallet.** Offer files use `payFees:false`; the settler pays. Attestations go through a fee-sponsored relayer; verify pages are read-only.
4. **Real chain evidence or nothing.** Every number in the submission is a tx hash on Preview: registry deploy, three campaigns, one coin offered to three, one settlement, two CONSUMED, one cancel, one withdraw. A `docs/WAVE-RESULTS.md` lists them.
5. **Business, stated plainly** (full model: `docs/BUSINESS_MODEL.md`). Customers: diaspora associations and relief NGOs anywhere (they already move money and need an audit trail), mutual-aid collectives, and platforms that want a verifiable-giving layer. Price: a settlement fee minted into a fee vault by the contract (e.g. 1%) plus a per-organisation reporting subscription. Market: a slice of the $40B+ platform-crowdfunding flow and the $685B remittance flow that goes to crisis response; ceiling for a hackathon team: small, state it. Evidence: one real organiser runs a pilot campaign on Preview with test funds; two or three donor groups (any country) answer "would you use this, who would pay", quoted verbatim including "no".
6. **QA that matches the threat model.** Attack tests for same-coin double counting, replayed offers, stale roots, settlement with a consumed input, reviewer key reuse. Run Tell (the Wave 3 leak scanner) on `OpenPalmRegistry.compact` and publish the bits-revealed report.
7. **Cut to the core.** AI copilot stays but is not pitched; Celestia is a flag, not a feature; milestones are attestations only. The demo must be flawless, not wide.
8. **Honest limits section** in README, deck and video.

## 12. Sign-in (added 2026-11-17)

- **Givers never need an account.** Pledging, My pledges and verify pages work with a wallet alone or no wallet at all; adding a giver account would create the donor list we promise does not exist.
- **Organisers, reviewers and admins sign in** with either an email magic link or their **Midnight wallet** (Lace, DApp connector `signData` with the unshielded key over a server nonce: "Sign in to OpenPalm, nonce, domain, issued-at"). The server verifies the signature and the verifying key, then issues a Supabase session for a wallet-linked profile. No password, no seed, no key ever leaves the wallet.
- A wallet-linked profile stores the unshielded address only because organisers and reviewers are public by design (D13).
