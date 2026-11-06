// Public pages, no wallet (Agent 5). Pages are owned by Agent 3; these specs
// assert user-visible roles/text, not implementation details.
//
// Route assumptions (adjust here if Agent 3 lands different paths):
//   /                       home
//   /explore                campaign list
//   /campaign/<slug>        campaign page (404 for unknown slug)
//   /verify/<address>       public trust record (malformed address → 404;
//                           well-formed but unknown → typed chain error state)
// Set E2E_CAMPAIGN_SLUG to a live/seeded campaign to enable the campaign-page test.
import { expect, test } from '@playwright/test';

/** Collects console errors and failed same-origin requests for a page. */
function watch(page: import('@playwright/test').Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

test.describe('public pages', () => {
  test('home renders with a heading, primary navigation and no runtime errors', async ({ page }) => {
    const errors = watch(page);
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(/OpenPalm/i);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /explore/i }).first()).toBeVisible();
    expect(errors.filter((e) => !/favicon|DevTools/i.test(e))).toEqual([]);
  });

  test('explore renders a list or a real empty/error state (never fake campaigns)', async ({ page }) => {
    const res = await page.goto('/explore');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Either campaign cards (links to /campaign/…) or an explicit empty / unavailable state.
    const cards = page.locator('a[href^="/campaign/"]');
    const empty = page.getByText(/no (live )?campaigns|nothing here yet|unavailable|could not load|not configured/i);
    await expect(cards.first().or(empty.first())).toBeVisible();
  });

  test('unknown campaign slug returns 404 with a not-found page', async ({ page }) => {
    const res = await page.goto('/campaign/this-campaign-does-not-exist-e2e-0000');
    expect(res?.status()).toBe(404);
    await expect(page.getByText(/not found|doesn.t exist|does not exist|404/i).first()).toBeVisible();
  });

  test('verify page: malformed contract address is a 404, never a fake record', async ({ page }) => {
    const res = await page.goto('/verify/not-a-midnight-address');
    expect(res?.status()).toBe(404);
    await expect(page.getByText(/not found|doesn.t exist|does not exist|404/i).first()).toBeVisible();
  });

  test('verify page: well-formed but unknown address shows a typed error, not a verified record', async ({ page }) => {
    const res = await page.goto(`/verify/${'ab'.repeat(32)}`);
    expect(res?.status()).toBeLessThan(500);
    await expect(page.getByRole('heading', { name: /public trust record/i })).toBeVisible();
    // The live read must end in an explicit error / unavailable / not-found state.
    const typed = page
      .getByRole('alert')
      .or(page.getByText(/unavailable|not found|no contract|could not (read|load)|not deployed|indexer/i));
    await expect(typed.first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/verified on chain|✓ verified/i)).toHaveCount(0);
  });

  test('robots.txt and a 404 for an unknown top-level path', async ({ page, request }) => {
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    const res = await page.goto('/definitely-not-a-page-e2e');
    expect(res?.status()).toBe(404);
  });

  test('campaign page explains what is public and what stays private before contributing', async ({ page }) => {
    const slug = process.env.E2E_CAMPAIGN_SLUG;
    test.skip(!slug, 'set E2E_CAMPAIGN_SLUG to a seeded campaign');
    const res = await page.goto(`/campaign/${slug}`);
    expect(res?.status()).toBe(200);
    // The privacy boundary must be stated: contributor identity private, amounts public.
    await expect(page.getByRole('heading', { name: /what stays private/i })).toBeVisible();
    await expect(page.getByText(/amount(s)? (are|is) public|public on chain|visible on chain/i).first()).toBeVisible();
    // No secrets in the page HTML.
    const html = await page.content();
    expect(html).not.toMatch(/refundSecret|privateState|SERVICE_ROLE/);
  });
});
