import { devices, expect, test } from '@playwright/test';
import { mockBackends, signIn } from './mock';

// The Gold card on a price page. Most visits to /prices come from a search for
// the price, so this is where a visitor first hears what Gold adds. Only the
// web free week shows here, since the alerts card already holds the App Store.

const HEADING = /See what your stack is worth at today's gold price/;

function card(page: import('@playwright/test').Page) {
  return page.getByRole('heading', { name: HEADING }).locator('..');
}

test("a guest on a computer gets the free week on the gold price page, under the page's own campaign", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the iPhone keeps the App Store button');
  await mockBackends(page);
  const steps: Array<Record<string, unknown>> = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/v1/funnel') && r.method() === 'POST') steps.push(r.postDataJSON());
  });
  await page.goto('/prices/gold');
  await expect(page.getByRole('heading', { name: HEADING })).toBeVisible();
  await expect(card(page).getByRole('link', { name: 'Start your stack' })).toHaveAttribute('href', '/stack?add=1');
  await card(page).getByRole('button', { name: 'Try Gold free for a week' }).click();
  await expect.poll(() => steps.length).toBe(1);
  await page.getByRole('dialog').getByRole('button', { name: 'Start my free week' }).click();
  await expect(page).toHaveURL(/\/auth\?redirect=checkout&plan=yearly/);
  expect(steps).toEqual([
    { step: 'gold_view', campaign: 'webapp-prices' },
    { step: 'plan_tap', plan: 'yearly', campaign: 'webapp-prices' },
  ]);
});

test('a signed in free account starts checkout from the price page with its campaign', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the iPhone keeps the App Store button');
  await signIn(page);
  await mockBackends(page);
  const checkouts: Array<Record<string, unknown>> = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/v1/stripe/create-checkout-session') && r.method() === 'POST') checkouts.push(r.postDataJSON());
  });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Stripe checkout</h1>' }));
  await page.goto('/prices/silver');
  await page.getByRole('button', { name: 'Try Gold free for a week' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start my free week' }).click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
  expect(checkouts).toHaveLength(1);
  expect(checkouts[0].campaign).toBe('webapp-prices');
});

for (const tier of ['gold', 'lifetime'] as const) {
  test(`an account with ${tier} isn't offered Gold on the price page`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the iPhone never sees the free week here');
    await signIn(page);
    await mockBackends(page, { tier });
    const plan = page.waitForResponse((r) => r.url().includes('/rest/v1/profiles'));
    await page.goto('/prices/gold');
    await plan;
    await page.waitForTimeout(500);
    await expect(page.getByRole('heading', { name: /Get a push when gold hits your number/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: HEADING })).toHaveCount(0);
    await expect(page.getByTestId('prices-gold-pending')).toHaveCount(0);
  });
}

test("an iPhone gets no Gold card, so the alerts card's App Store button isn't doubled", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'only the iPhone project is an iPhone');
  await mockBackends(page);
  await page.goto('/prices/gold');
  await expect(page.getByRole('heading', { name: /Get a push when gold hits your number/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: HEADING })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try Gold free for a week' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Set an alert in the app/ })).toHaveAttribute('href', /ct=webapp-alerts/);
});

test.describe('on an Android phone', () => {
  const { defaultBrowserType: _browser, ...pixel } = devices['Pixel 7'];
  void _browser;
  test.use(pixel);

  // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from this pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'one run is enough, the device settings are the same in both');
  });

  test('a visitor gets the free week on the price page', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/prices/gold');
    await expect(card(page).getByRole('button', { name: 'Try Gold free for a week' })).toBeVisible();
  });

  test("the alerts card says alerts are iPhone only and shows no App Store button, which can't open there", async ({ page }) => {
    await mockBackends(page);
    await page.goto('/prices/silver');
    await expect(page.getByRole('heading', { name: 'Price alerts are iPhone only for now' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Get a push when silver hits your number/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Set an alert in the app/ })).toHaveCount(0);
  });
});

test('a computer keeps the App Store button on the alerts card', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the iPhone test above checks its own button');
  await mockBackends(page);
  await page.goto('/prices/gold');
  await expect(page.getByRole('heading', { name: /Get a push when gold hits your number/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Set an alert in the app/ })).toHaveAttribute('href', /ct=webapp-alerts/);
});
