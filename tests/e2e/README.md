# End-to-end tests (Playwright)

Owner: Agent 5. Config: `playwright.config.ts` (chromium, baseURL `http://localhost:3105`, starts `NEXT_DIST_DIR=.next-a5 npx next dev -p 3105` unless `E2E_BASE_URL` is set).

```bash
npx playwright test                         # starts its own dev server on :3105
E2E_BASE_URL=https://staging.example npx playwright test   # against a running deploy
E2E_CAMPAIGN_SLUG=<seeded-slug> npx playwright test        # enables the campaign-page privacy test
```

## `public.spec.ts` — no wallet

Home, explore (real list or real empty/error state), 404 for an unknown campaign slug and an unknown path, `robots.txt`, verify page with an invalid address (typed error, never a "verified" badge), and the campaign page's privacy explanation (needs `E2E_CAMPAIGN_SLUG`). Route assumptions are listed at the top of the spec.

## Wallet-driven lifecycle — NOT runnable yet

Needs: Docker (local devnet: node + indexer + proof server, `npm run env:up`), Lace with Midnight enabled in a persistent Chromium profile, funded test wallets (tNIGHT → DUST), tUSD from `MockShieldedUSD`, and Supabase with seed users. Playwright cannot drive the Lace extension popup headlessly in a stable way, so the plan is:

1. **Fixture**: `chromium.launchPersistentContext(profileDir, { headless: false, args: ['--load-extension=<lace>', '--disable-extensions-except=<lace>'] })`, one profile per role (organizer, admin, 3 reviewers, 3 beneficiaries, 2 contributors). Each profile's Lace is pre-imported from a test seed kept **outside the repo** (env path), never logged.
2. **Approve popups**: a helper waits for the Lace page (`context.waitForEvent('page')`), clicks "Authorize"/"Sign" by role, and returns. Every tx then waits for the UI's indexer-confirmed state, never for a toast.
3. **Flow** (mirrors the devnet acceptance flow):
   1. Organizer drafts + submits; admin approves and assigns reviewers/beneficiaries.
   2. Each of the 8 parties opens the key page → vault secret created, only the public key posted (assert: request body has no 64-hex secret other than the public key; vault backup downloadable).
   3. Admin deploys; server marks `live` only after the on-chain parameter check (assert the verify page shows every sealed field incl. token color).
   4. Two contributors fund all three milestones; assert the campaign page shows amounts public, contributor identity absent, and that each contributor's receipt exists only in their own IndexedDB.
   5. `finalizeFunding` → FUNDED. Organizer uploads evidence → hash committed on chain; reviewers 0 and 2 approve; reviewer 1 tries to vote twice → typed error.
   6. Beneficiary 0 claims each coin; wrong beneficiary sees "Only the milestone's beneficiary can claim".
   7. Second campaign: miss the target, advance past the deadline (devnet time), refund with the right vault, fail with a wiped vault.
   8. Third campaign: admin cancel mid-review; approved milestone claimable, others refundable.
4. **Privacy checks in-browser**: intercept all requests (`page.route('**/*')`) and fail the test if any body/query contains a vault secret, refund secret or wallet seed.

This suite should live in `tests/e2e/lifecycle.wallet.spec.ts` behind `E2E_WALLET=1` and is out of scope for CI until a stable Lace automation story exists. The same flow is covered without a browser by Agent 1's devnet suite (`tests/devnet`).
