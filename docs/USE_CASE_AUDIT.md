# Use-case audit: where privacy actually matters

Written 2026-11-17 as product engineer, after re-reading the Midnight team's feedback. Purpose: be honest about what problem OpenPalm solves, and for whom privacy is real rather than decorative.

## 1. Did we do what Jay suggested?

| Jay said | What we did | Status |
|---|---|---|
| "Everyone has done credential verification a million times. Crowdfunding is more interesting." | Dropped credentials entirely. OpenPalm is crowdfunding only. | Done |
| "Look into offer files to do it without spreading liquidity between contracts." | Pledges are Zswap Offer Files. One shared `OpenPalmRegistry` serves every campaign; no per-campaign escrow contracts. Money stays in the giver's wallet until settlement, and one coin can back several campaigns at once. Codec, builder, settlement engine and six experiments with real WASM proofs exist. | Built and proven offline. **Not yet on chain**: Preview moved to Ledger 9 and the upgrade is in progress. |
| "Most people who do that work don't have a problem publicizing what they do, so the privacy angle may not be that important." | We did not build ZK-KYC for organisers. Organisers and reviewers are public and named. | Agreed and applied (D13) |

## 2. Taking his privacy point seriously

He is right for the common case. A flood-relief organiser in Nepal, Bhutan or Indonesia wants to be seen. Most people giving to flood relief do not mind being known either. If OpenPalm's pitch were "private giving for flood relief", it would be solving a problem most users do not have.

So for mainstream relief, **privacy is not the reason to use OpenPalm.** The reasons are:

1. **Proof.** Totals anyone can check, read from the chain, not asserted by a platform.
2. **Scam resistance.** Nothing moves until named reviewers attest and the target is met, so a copycat appeal has nothing to collect.
3. **Shared liquidity.** One pledge can back the footbridge, the clinic and the school; whichever is funded first uses it, the others end on their own. Nothing is stranded in an appeal that never pays out.

Privacy stays on by default because it costs the giver nothing, but it is not the headline for relief.

## 3. Where privacy is not decorative (our push-back)

Jay's point is about organisers. Privacy matters for two other people: **some donors** and **some beneficiaries**.

### A. Donors to causes that are dangerous to support

- **Russia.** At least 76 criminal cases have been opened over donations to the Anti-Corruption Foundation (Navalny's FBK) after it was labelled "extremist". People have been sentenced to three years in prison for donating €16, and 3.5 years for €38. Investigators found donors through the payment processor's merchant ID. Scientists and university staff are now being prosecuted for donations made years earlier; a customs official was fired over €28. ([Meduza](https://meduza.io/en/news/2025/08/04/russia-has-opened-76-criminal-cases-over-donations-to-navalny-founded-anti-corruption-foundation-in-past-three-years), [Novaya Gazeta Europe, €16](https://novayagazeta.eu/amp/en/articles/2025/07/15/russian-man-sentenced-to-3-years-in-prison-for-donating-eur16-to-navalnys-anti-corruption-foundation-en-news), [Novaya Gazeta Europe, €38](https://novayagazeta.eu/amp/en/articles/2025/02/25/russian-volunteer-jailed-for-donating-eur38-to-navalny-foundation-en-news), [Mediazona](https://en.zona.media/article/2026/10/20/antiscience), [Novaya Gazeta Europe, fired](https://novayagazeta.eu/en/articles/2026/05/12/russian-customs-official-fired-from-her-job-over-eur28-donation-to-anti-corruption-foundation-en-news))
- **Platform leaks.** In 2022 a crowdfunding platform's database was leaked: 92,845 donors' names, emails and locations, then the full donor history of every campaign, plus ~1,400 organisers' ID documents. Newsrooms contacted and published named donors. Whatever one thinks of the cause, a donor list that exists can be leaked. ([Vice](https://www.vice.com/en/article/givesendgo-donor-list-hacker-leak), [CyberScoop](https://cyberscoop.com/freedom-convoy-donors-exposed-in-possible-cyberattack-on-givesendgo-crowdfunding-site/), [Daily Dot](https://dailydot.com/givesendgo-trucker-convoy-hack-leak))
- **Protest and conflict relief.** Giving to victims of a protest crackdown is political in a way that giving to a flood bridge is not (Nepal 2025 protest-victim fundraising; refugee and exile aid).

What OpenPalm does here: the giver's coin is shielded, the platform never holds a donor list, and there is no payment processor to subpoena. **There is no list to leak.**

### B. Beneficiaries whose need is sensitive

- Survivors of domestic or sexual violence must keep their location private; traditional platforms require ID and bank details that staff can connect to the story. ([CoinDesk](https://coindesk.com/sexual-assault-survivor-crypto-women-bitcoin), [Sharity case study](https://sharityglobal.com/wp-content/uploads/2025/06/Case-Study_-Assessing-Financial-Stability-of-DV-Shelters.pdf))
- Medical and housing campaigners report that publishing personal details invites judgement and probing from the public. ([SFU thesis, 24 interviews](https://summit.sfu.ca/item/38373))

What OpenPalm does here: **selective disclosure.** Evidence (medical reports, invoices, shelter details) is visible only to the three named reviewers; the public sees the reviewers' attestations and a SHA-256 fingerprint on chain. The public can verify *that* qualified people checked it without seeing *what* it is.

## 4. Resulting positioning

**Proof for every cause. Privacy where it protects people.**

| Cause type | Organiser | Donor | Beneficiary details | Why OpenPalm |
|---|---|---|---|---|
| Disaster relief (Nepal, Bhutan, Indonesia) | Public | Private by default (costless) | Public | Proof, scam resistance, shared liquidity |
| Medical / survivor support | Public organiser (clinic, shelter, NGO) | Private | **Reviewers only**; public sees attestation + fingerprint | Proof without exposing the person |
| Politically sensitive causes (legal defence, protest victims, independent media) | Public or pseudonymous org | **Private, essential** | Reviewers only | No donor list exists to leak or subpoena |

## 5. What changes in the product

- Home page headline leads with proof and scam resistance; privacy is the second line, stated as "no donor list exists".
- Campaign page shows a short **"Who sees what"** block: public, reviewers only, nobody.
- Campaign creation offers a **sensitive beneficiary** option that keeps beneficiary details reviewer-only (already how evidence works; now explicit).
- Demo campaigns: Nepal floods (Aug 2026), Bhutan flash floods (Oct 2025), Indonesia Sumatra floods (Nov–Dec 2025), all clearly labelled as test-network demonstrations, not real appeals.
- Future: selective-disclosure **giving receipts**: prove to a tax office you gave X to a registered cause, without making the donation public.

## 6. Limits we state plainly

- A giver who publishes their own receipt de-anonymises themselves; a lone pledge at an unusual time can be timing-linked.
- Fiat on-ramps carry their own KYC; privacy is from the public, the platform and other donors, not necessarily from an exchange.
- For flood relief specifically, many donors would happily be public. We do not pretend otherwise.
