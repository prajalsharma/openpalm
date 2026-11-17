# OpenPalm business model

Written 2026-11-17. Honest numbers only; every assumption is labelled.

## What we sell

OpenPalm sells **verifiable giving**: proof that money for a cause went where it was promised, without exposing who gave. Three products sit on one shared registry and offer service.

| Product | Buyer | What they get | How we charge |
|---|---|---|---|
| **Campaign settlement** | any organiser | private pledges, one-transaction settlement, public verify page | **1% settlement fee**, taken by the contract at withdraw (`feeBps`, capped at 5% on chain). Givers pay nothing to pledge. |
| **Verified organiser plan** | diaspora associations, mutual-aid groups, small NGOs | verified badge, named reviewer network, branded campaign pages, donor-facing impact reports generated from chain data, audit export | **$49–199 / month** per organisation (assumption to test) |
| **Pledge rails API** | other Midnight apps, existing crowdfunding and remittance platforms | the offer-file pledge builder, MIP-0006 offer service with liveness monitor, settlement engine as a hosted API | **usage-based**: per settled offer, plus a hosted-service fee |

## Why someone pays

- **Organisers** pay because a verify page that anyone can check raises more than a page that asks for trust, and because a copycat appeal cannot collect their money.
- **Associations and NGOs** pay for the audit trail they already produce by hand (spreadsheets, bank screenshots) and for reviewer attestations that funders accept.
- **Platforms** pay because building private, non-exclusive pledges on Midnight is months of work we have already done.

## What keeps the project going

1. **Protocol revenue that scales with use.** The settlement fee lands in an on-chain fee vault (`withdrawFees`), so revenue is visible and does not depend on us invoicing anyone.
2. **Ecosystem grants for the shared infrastructure.** The offer service, liveness monitor and published offer-file measurements are public goods for Midnight; that part is grant-funded, the app part is fee-funded.
3. **Partnerships, not ads.** No donor data is sold or shown to anyone: there is none to sell. That is the moat, not a cost.
4. **Low running cost.** One Vercel app, one Postgres, one indexer worker, one settler wallet that pays DUST. Settlement fees cover DUST many times over.

## Rough sizing (assumptions, not forecasts)

- Platform crowdfunding: GoFundMe alone reports $40B+ raised since 2010 and $330M for disaster relief in 2025 (company-reported).
- Diaspora remittances to developing countries: about $685B a year (World Bank).
- If OpenPalm settled **$5M a year** through verified organisers at 1%, that is **$50k** in fees, plus subscriptions. Small, and stated as small. The path to more is the rails API inside larger platforms.

## Who we are talking to first

- Diaspora associations that ran separate appeals for the same disaster.
- Local relief organisers who were asked "how do we know the money arrived?".
- Two questions for each, quoted verbatim in the submission even if the answer is no: "Would you use this?" and "Who would pay for it?"

## Risks, stated plainly

- Test network and test token only today; real money needs a mainnet asset and fiat on-ramps we have not built.
- Regulation of charitable fundraising varies by country; organisers stay responsible for their own registration.
- The settler can delay settlement (it cannot forge pledges or see givers).
- Adoption is unproven: zero paying customers today.
