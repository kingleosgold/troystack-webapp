import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { DEALER_LINK_PREVIEW, holdRequests, mockBackends, SAMPLE_HOLDINGS, signIn, USER_ID } from './mock';

const SHOTS = process.env.E2E_SCREENS === '1';

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `e2e/screens/${test.info().project.name}-${name}.png`, fullPage: true });
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** The house style has no long dashes anywhere on the page. */
async function expectNoLongDashes(page: Page) {
  const text = await page.locator('body').innerText();
  expect(text, 'page text has an em dash').not.toContain('\u2014');
}

const PAGES: Array<[string, string | RegExp]> = [
  ['/', /Your gold and silver, valued live/i],
  ['/prices/silver', /Silver spot price/],
  ['/signal', /Metals news, with Troy's read/],
  ['/signal/evening-signal-2026-10-08', /The Stack Signal, October 8, 2026/],
  ['/podcast', /The Stack Signal/],
  ['/vault', /Vault/i],
  ['/tools', /Calculators for stackers/],
  ['/tools/melt', /Melt value/i],
  ['/tools/junk-silver', /Junk silver/i],
  ['/tools/what-if', /What if/i],
  ['/tools/stacking-history', /Stacking history/i],
  ['/tools/ratio', /ratio/i],
  ['/calculator', /What does your stack actually buy/],
  ['/speculation', /What if your stack was worth more/],
  ['/coins', /Coin and bar values/],
  ['/coins/morgan-silver-dollar', /Morgan silver dollar/],
  ['/coins/not-a-coin', /That coin isn't here/],
  ['/dealers', /Buying gold and silver online/],
  ['/app', /Your stack and Troy/],
  ['/stack', /stack/i],
  ['/settings', /Settings/],
  ['/delete-account', /Delete your TroyStack account/],
  ['/auth', /Sign in to TroyStack/],
  ['/developers', /TroyStack API/],
  ['/privacy', /Privacy Policy/],
  ['/terms', /Terms of Service/],
  ['/nope', /That page isn't here/],
];


/** Client-side navigation, the way a link inside the app moves, so cached data stays. */
/** Puts the page in the background or brings it back, as switching tabs does. */
async function setVisible(page: Page, visible: boolean) {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'visible' : 'hidden') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => !v });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }, visible);
}

async function goInApp(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

test.describe('every page', () => {
  for (const [path, heading] of PAGES) {
    test(`renders ${path}`, async ({ page }) => {
      const errors = watchErrors(page);
      await mockBackends(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(heading, { timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await expectNoLongDashes(page);
      expect(errors).toEqual([]);
      await shot(page, path === '/' ? 'home' : path.slice(1).replace(/\//g, '_'));
    });
  }
});

test.describe('typed sign-up and sign-in addresses', () => {
  for (const [path, heading] of [['/signup', 'Make your free account'], ['/login', 'Sign in to TroyStack']] as const) {
    test(`${path} opens the right form, not the 404 page`, async ({ page }) => {
      const errors = watchErrors(page);
      await mockBackends(page);
      await page.goto(`${path}?next=/troy`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(heading, { timeout: 15_000 });
      await expect(page).toHaveURL(/\/auth\?/);
      const url = new URL(page.url());
      expect(url.searchParams.get('next')).toBe('/troy');
      expect(errors).toEqual([]);
      await shot(page, path.slice(1));
    });
  }
});

test.describe('typed pricing, download and help addresses', () => {
  for (const [path, heading, to] of [
    ['/pricing', 'Troy, all day, around your stack', '/gold'],
    ['/lifetime', 'Troy, all day, around your stack', '/gold'],
    ['/download', 'Your stack and Troy, wherever you are', '/app'],
    ['/support', 'Settings', '/settings'],
  ] as const) {
    test(`${path} opens ${to}, not the 404 page`, async ({ page }) => {
      const errors = watchErrors(page);
      await mockBackends(page);
      await page.goto(`${path}?campaign=site-pricing`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(heading, { timeout: 15_000 });
      const url = new URL(page.url());
      expect(url.pathname).toBe(to);
      expect(url.searchParams.get('campaign')).toBe('site-pricing');
      if (to === '/app') {
        // The App Store link carries the link's token, not the page's own.
        const store = new URL(await page.locator('main').getByRole('link', { name: /App Store/ }).first().getAttribute('href') ?? '');
        expect(store.searchParams.get('ct')).toBe('site-pricing');
      }
      if (to === '/settings') {
        // A signed-out visitor still gets the support address.
        await expect(page.getByRole('link', { name: /Email support/ })).toBeVisible();
      }
      expect(errors).toEqual([]);
      await shot(page, path.slice(1));
    });
  }
});

test('/app keeps its own token without a site link, and drops a token that isn\'t a site one', async ({ page }) => {
  const errors = watchErrors(page);
  await mockBackends(page);
  for (const [query, ct] of [['', 'webapp-getapp'], ['?campaign=evil', 'webapp-getapp'], ['?campaign=Site-X', 'webapp-getapp'], [`?campaign=site-${'a'.repeat(33)}`, 'webapp-getapp'], [`?campaign=site-${'a'.repeat(32)}`, `site-${'a'.repeat(32)}`], ['?campaign=site-podcast', 'site-podcast']] as const) {
    await page.goto(`/app${query}`);
    const store = new URL(await page.locator('main').getByRole('link', { name: /App Store/ }).first().getAttribute('href') ?? '');
    expect(store.searchParams.get('ct')).toBe(ct);
  }
  expect(errors).toEqual([]);
});

test('home shows live prices and Troy\'s read', async ({ page }) => {
  await mockBackends(page);
  await page.goto('/');
  await expect(page.getByText('$4,180.80').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/PBOC's record physical buying/).filter({ visible: true }).first()).toBeVisible();
});

test('pages fit a small phone without scrolling sideways', async ({ page }) => {
  await mockBackends(page);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ['/', '/prices/gold', '/signal', '/tools/melt', '/tools/what-if', '/troy', '/stack', '/app', '/developers', '/privacy', '/terms', '/calculator', '/gold']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test("platinum's long-run chart starts where its real prices do", async ({ page }) => {
  await mockBackends(page);
  await page.goto('/prices/platinum');
  await page.getByRole('tab', { name: 'All' }).click();
  await expect(page.getByText('Platinum prices on TroyStack go back to March 2025.')).toBeVisible();
  // The API repeats the first recorded price back to 1915, and none of those repeats is drawn.
  await expect(page.getByText('since March 2025')).toBeVisible();
  await expect(page.getByText('over the full history')).toHaveCount(0);
  await page.getByRole('tab', { name: '1Y' }).click();
  await expect(page.getByText(/prices on TroyStack go back to/)).toHaveCount(0);
});

test('signal hides one-liners that were cut off', async ({ page }) => {
  await mockBackends(page);
  await page.goto('/signal');
  await expect(page.getByText("Gold's Resilience Tested by Fluctuating Yields").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/^Gold shines as$/)).toHaveCount(0);
});

test.describe("Troy's starter questions", () => {
  test('a guest gets three market questions that rotate by day, and no scan', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-21T17:00:00Z') });
    await mockBackends(page);
    await page.goto('/troy');
    const group = page.getByRole('group', { name: 'Questions to start with' });
    await expect(group.getByRole('button')).toHaveCount(3);
    await expect(group.getByRole('button', { name: 'Scan a receipt' })).toHaveCount(0);
    await expect(group.getByRole('button', { name: 'Metals this week' })).toHaveCount(0);
    await expectNoLongDashes(page);
    await shot(page, 'troy-starters-guest');
  });

  test("a signed-in stack gets How's my stack first, questions on its own metals and Scan a receipt", async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-21T17:00:00Z') });
    await signIn(page);
    await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    await page.goto('/troy');
    const group = page.getByRole('group', { name: 'Questions to start with' });
    const asks = group.getByRole('button').filter({ hasNotText: /Today's brief|Scan a receipt/ });
    await expect(asks.first()).toHaveText("How's my stack?");
    await expect(asks).toHaveCount(3);
    await expect(group.getByRole('button', { name: /My (platinum|palladium)/ })).toHaveCount(0);
    await expect(group.getByRole('button', { name: 'Scan a receipt' })).toBeVisible();
    await expectNoLongDashes(page);
    await shot(page, 'troy-starters-stack');
    // The chip opens the composer's own photo picker, so there's one scan input on the page.
    await expect(page.locator('input[type=file][accept="image/*"]')).toHaveCount(1);
    const chooser = page.waitForEvent('filechooser');
    await group.getByRole('button', { name: 'Scan a receipt' }).click();
    expect((await chooser).isMultiple()).toBe(false);
  });
});

test.describe('Troy for visitors', () => {
  test('answers three questions, then offers an account and the free week', async ({ page }) => {
    await mockBackends(page, { visitorQuota: { questionsUsed: 2, questionsLimit: 3, resetsAt: new Date(Date.now() + 6 * 3600_000).toISOString() } });
    await page.goto('/troy');
    await expect(page.getByText('1 of 3 free questions left today')).toBeVisible();
    await page.getByRole('group', { name: 'Questions to start with' }).getByRole('button').first().click();
    await expect(page.getByRole('dialog', { name: 'Before you talk to Troy' })).toBeVisible();
    await page.getByRole('button', { name: 'I understand' }).click();
    await expect(page.getByText(/The move came after the Fed minutes/)).toBeVisible();
    await shot(page, 'troy-answer');

    // That was the third. The limit shows right away, so a fourth question
    // isn't typed only to be turned away.
    await expect(page.getByText(/That's today's 3 free questions/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create a free account' })).toBeVisible();
    await expect(page.getByRole('textbox')).toBeDisabled();
    await expectNoLongDashes(page);
    await shot(page, 'troy-limit');
  });

  test('asks visitors to sign in when the visitor route is not live', async ({ page }) => {
    await mockBackends(page, { visitorQuota: null });
    await page.goto('/troy');
    await expect(page.getByText('Sign in to ask Troy')).toBeVisible();
  });

  test("a question that doesn't get through comes off the chat, can be asked again and isn't sent as history", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('troy_ai_consent_v1', '{"version":1}'));
    const mock = await mockBackends(page, { failAsks: 1 });
    await page.goto('/troy');
    await page.getByRole('textbox').fill('What is junk silver worth');
    await page.getByRole('button', { name: 'Send' }).click();
    const card = page.getByRole('alert').filter({ hasText: "Troy couldn't answer that just now." });
    await expect(card).toBeVisible();
    await expect(page.getByText('What is junk silver worth'), 'only on the card, not in the chat').toHaveCount(1);
    expect(await page.evaluate(() => sessionStorage.getItem('troy_visitor_chat_v1'))).not.toContain('junk silver');

    await card.getByRole('button', { name: 'Ask again' }).click();
    await expect(page.getByText(/The move came after the Fed minutes/)).toBeVisible();
    await expect(card).toHaveCount(0);
    await page.getByRole('textbox').fill('And platinum?');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText(/The move came after the Fed minutes/)).toHaveCount(2);
    expect(mock.asks.map((a) => a.message)).toEqual(['What is junk silver worth', 'What is junk silver worth', 'And platinum?']);
    expect(mock.asks.map((a) => a.history.length)).toEqual([0, 0, 2]);
    expect(mock.asks[2].history[0]).toEqual({ role: 'user', content: 'What is junk silver worth' });
  });

  test('a question from another page is asked on arrival', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('troy_ai_consent_v1', '{"version":1}'));
    await mockBackends(page);
    await page.goto('/troy?q=What%20is%20junk%20silver%20worth');
    await expect(page.getByText('What is junk silver worth')).toBeVisible();
    await expect(page.getByText(/The move came after the Fed minutes/)).toBeVisible();
  });
});

test.describe('Troy for an account', () => {
  test("a dealer card carries the same disclosure line as the app's", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('troy_ai_consent_v1', '{"version":1}'));
    await signIn(page);
    await mockBackends(page, { replyPreview: DEALER_LINK_PREVIEW });
    await page.goto('/troy');
    await page.getByRole('textbox', { name: 'Message Troy' }).fill('Where should I buy silver?');
    await page.getByRole('button', { name: 'Send' }).click();
    const link = page.getByRole('link', { name: 'Shop silver at SD Bullion' });
    await expect(link).toHaveAttribute('href', 'https://www.sdbullion.com/silver');
    await expect(link).toHaveAttribute('rel', /sponsored/);
    await expect(page.getByText('We may earn a commission from these links.')).toBeVisible();
    await shot(page, 'troy-dealer-card');
  });
});

test.describe('free week', () => {
  test('starts on the web on a computer, or in the App Store on an iPhone', async ({ page }, info) => {
    await mockBackends(page);
    await page.goto('/settings');
    await page.getByText('Try Gold free for a week').first().click();
    const sheet = page.getByRole('dialog', { name: 'Try Gold free for a week' });
    await expect(sheet).toBeVisible();
    if (info.project.name === 'iphone') {
      const store = sheet.getByRole('link', { name: /App Store/ }).first();
      await expect(store).toHaveAttribute('href', /ct=webapp-settings/);
      await shot(page, 'trial-iphone');
    } else {
      await expect(sheet.getByRole('radio', { name: /Yearly/ })).toHaveAttribute('aria-checked', 'true');
      await expect(sheet.getByRole('img', { name: /QR code/ })).toBeVisible();
      await shot(page, 'trial-desktop');
      await sheet.getByRole('button', { name: 'Start my free week' }).click();
      await expect(page).toHaveURL(/\/auth\?redirect=checkout&plan=yearly/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start your free week of Gold');
      await expect(page.getByText(/free for 7 days, then \$39\.99 a year/)).toBeVisible();
    }
  });
});

test('a troystack.com trial link goes from sign-in straight to checkout, tagged with where it came from', async ({ page }) => {
  await signIn(page);
  await mockBackends(page);
  const checkout = page.waitForRequest((r) => r.url().endsWith('/v1/stripe/create-checkout-session') && r.method() === 'POST');
  await page.goto('/auth?mode=signup&redirect=checkout&plan=monthly&campaign=site-pricing');
  const req = await checkout;
  const body = req.postDataJSON();
  expect(body.campaign).toBe('site-pricing');
  expect(body.price_id).toBe('price_e2e_monthly');
  expect(req.headers()['authorization']).toMatch(/^Bearer /);
});

test.describe('vault', () => {
  test("a Gold account sees a way to retry when the 30-day history doesn't load", async ({ page }) => {
    await signIn(page);
    await mockBackends(page, { tier: 'gold', failVaultHistory: true });
    await page.goto('/vault');
    await expect(page.getByText("The 30-day history didn't load.")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

test.describe('stack', () => {
  test('a visitor can add a holding and see it valued at spot', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/stack?add=1');
    const dialog = page.getByRole('dialog', { name: 'Add a holding' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Product').fill('American Silver Eagle');
    await dialog.getByLabel('Quantity').fill('20');
    await dialog.getByLabel('Price per piece').fill('38');
    await dialog.getByRole('button', { name: 'Add to stack' }).click();
    await expect(dialog).toBeHidden();
    // 20 oz at $60.24
    await expect(page.getByText('$1,204.80').filter({ visible: true }).first()).toBeVisible();
    await shot(page, 'stack-guest');
  });

  test('signing out drops the cached guest stack along with the stored one', async ({ page }) => {
    await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    await page.goto('/stack?add=1');
    const dialog = page.getByRole('dialog', { name: 'Add a holding' });
    await dialog.getByLabel('Product').fill('South African Krugerrand');
    await dialog.getByRole('button', { name: 'Add to stack' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('South African Krugerrand').filter({ visible: true }).first()).toBeVisible();

    // Sign in on the page. The account already has holdings, so the guest
    // stack stays in this browser rather than moving in.
    await goInApp(page, '/auth');
    await page.getByLabel('Email').fill('stacker@example.com');
    await page.getByLabel('Password', { exact: true }).fill('correct horse');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    // Reading the account keeps a copy of its stack for reading offline.
    const copies = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('troystack_stack_copy_')).length);
    await expect.poll(copies).toBe(1);

    await goInApp(page, '/settings');
    await page.locator('section').getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out', exact: true }).click();
    // Signing out lands on the home page, signed out, with no reload.
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sb-')).length)).toBe(0);
    expect(await copies(), 'the offline copy goes at sign-out too').toBe(0);

    // Back on the stack as a guest, nothing from before comes back.
    await goInApp(page, '/stack');
    await expect(page.getByRole('heading', { name: /stack/i }).first()).toBeVisible();
    await expect(page.getByText('South African Krugerrand')).toHaveCount(0);
  });

  test("clearing a visitor's stack empties it on every page", async ({ page }) => {
    await mockBackends(page);
    await page.goto('/stack?add=1');
    const dialog = page.getByRole('dialog', { name: 'Add a holding' });
    await dialog.getByLabel('Product').fill('American Silver Eagle');
    await dialog.getByRole('button', { name: 'Add to stack' }).click();
    await expect(dialog).toBeHidden();
    // Moving inside the app keeps the cached stack, which is what has to go.
    await goInApp(page, '/settings');
    await expect(page.getByText('1 holding, as CSV')).toBeVisible();
    await page.getByText("Clear this browser's stack").click();
    await page.getByRole('dialog', { name: "Clear this browser's stack?" }).getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText('Nothing to download yet')).toBeVisible();
    await goInApp(page, '/stack');
    await expect(page.getByText('American Silver Eagle')).toHaveCount(0);
  });

  test('clearing the purchase date drops the spot looked up for it', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/stack?add=1');
    const dialog = page.getByRole('dialog', { name: 'Add a holding' });
    await dialog.getByLabel('Product').fill('American Silver Eagle');
    await dialog.getByLabel('Price per piece').fill('50');
    await expect(dialog.getByText(/spot that day was \$47\.20/)).toBeVisible();
    await dialog.getByLabel('Purchase date').fill('');
    await expect(dialog.getByText(/spot that day was/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Add to stack' }).click();
    await expect(dialog).toBeHidden();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('stacktracker_holdings') || '[]'));
    expect(saved).toHaveLength(1);
    expect(saved[0].purchaseDate).toBe('');
    expect(saved[0].spotAtPurchase).toBeUndefined();
    expect(saved[0].premium).toBeUndefined();
  });

  test('a spreadsheet import that fails adds nothing, and trying again adds each row once', async ({ page }) => {
    await signIn(page);
    const mock = await mockBackends(page, { failInserts: 1 });
    await page.goto('/stack');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'my-stack.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Product,Metal,Oz per piece,Quantity,Price per piece,Note\nAmerican Silver Eagle,silver,1,20,38,"Tube one,\nfrom the show"\nGold Maple Leaf,gold,1,1,4050,\n'),
    });
    const sheet = page.getByRole('dialog', { name: 'Add from my-stack.csv' });
    await sheet.getByRole('button', { name: 'Add 2 to my stack' }).click();
    await expect(sheet.getByText("That didn't save, so nothing was added. Try again.")).toBeVisible();
    await sheet.getByRole('button', { name: 'Add 2 to my stack' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();
    // One insert per attempt, each carrying both rows, so the retry can't double anything.
    expect(mock.inserts).toHaveLength(2);
    for (const body of mock.inserts) expect(Array.isArray(body) ? body.length : 0).toBe(2);
    const eagle = (mock.inserts[1] as Array<{ type: string; notes: string }>).find((r) => r.type === 'American Silver Eagle');
    expect(JSON.parse(eagle!.notes).note).toBe('Tube one,\nfrom the show');
  });

  test('a holding added while the connection is down waits in the browser, then reaches the account', async ({ page }) => {
    await signIn(page);
    const mock = await mockBackends(page);
    await page.goto('/stack');
    await expect(page.getByText('Nothing in your stack yet')).toBeVisible();
    mock.setConnection(false);
    await page.getByRole('button', { name: 'Add a holding' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add a holding' });
    await dialog.getByLabel('Product').fill('American Silver Eagle');
    await dialog.getByLabel('Quantity').fill('20');
    await dialog.getByRole('button', { name: 'Add to stack' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('American Silver Eagle').first()).toBeVisible();
    await expect(page.getByText("One change is saved in this browser and will reach your account when you're back online.")).toBeVisible();
    expect(mock.inserts).toHaveLength(1);

    mock.setConnection(true);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByText(/saved in this browser and will reach your account/)).toHaveCount(0);
    expect(mock.inserts).toHaveLength(2);
    const [first, second] = mock.inserts as Array<{ id: string; type: string }>;
    expect(second.type).toBe('American Silver Eagle');
    expect(second.id, 'the same row is sent again, so it can never land twice').toBe(first.id);
  });

  test("changes the old site couldn't send reach the account, and their browser copies aren't offered again", async ({ page }) => {
    const id = '0b5ad7a0-6f1e-4c55-9b7e-3d1f5e2a9c01';
    const t = Date.parse('2026-10-08T14:00:00Z');
    await signIn(page);
    await page.addInitScript(
      ({ id, t }) => {
        if (sessionStorage.getItem('e2e_old_site')) return;
        sessionStorage.setItem('e2e_old_site', '1');
        const form = { weight: 1, weightUnit: 'oz', purchaseDate: '2026-10-08', notes: '' };
        localStorage.setItem(
          'stacktracker_pending_actions',
          JSON.stringify([
            { id: 'a1', type: 'add', data: { ...form, metal: 'gold', type: 'Gold Buffalo', quantity: 1, purchasePrice: 4100 }, timestamp: t },
            { id: 'a2', type: 'update', holdingId: id, data: { ...form, metal: 'silver', type: 'American Silver Eagle', quantity: 75, purchasePrice: 36.5 }, timestamp: t + 60_000 },
          ]),
        );
        localStorage.setItem(
          'stacktracker_holdings',
          JSON.stringify([{ ...form, id: `${t + 1}-abc1234`, metal: 'gold', type: 'Gold Buffalo', quantity: 1, purchasePrice: 4100 }]),
        );
      },
      { id, t },
    );
    const mock = await mockBackends(page, { holdings: [{ ...SAMPLE_HOLDINGS[0], id }, SAMPLE_HOLDINGS[1]] });
    await page.goto('/stack');
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();
    await expect.poll(() => mock.inserts.length).toBe(1);
    expect((mock.inserts[0] as { type: string; user_id: string }).type).toBe('Gold Buffalo');
    await expect.poll(() => mock.patches.length).toBe(1);
    expect(mock.patches[0].query).toContain(`id=eq.${id}`);
    expect(mock.patches[0].body.quantity).toBe(75);
    await expect(page.getByText(/you added before signing in/)).toHaveCount(0);
    await expect(page.getByText(/saved in this browser and will reach your account/)).toHaveCount(0);
    expect(await page.evaluate(() => [localStorage.getItem('stacktracker_pending_actions'), localStorage.getItem('stacktracker_holdings')])).toEqual([null, null]);
  });

  test("a reload while the account can't be reached shows the stack as last read, with changes waiting on top", async ({ page }) => {
    await signIn(page);
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    await page.goto('/stack');
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();
    mock.setConnection(false);
    mock.setReads(false);
    await page.getByRole('button', { name: 'Add a holding' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add a holding' });
    await dialog.getByLabel('Product').fill('Gold Buffalo');
    await dialog.getByRole('button', { name: 'Add to stack' }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    await expect(page.getByText(/Your account can't be reached right now, so this is your stack as of/)).toBeVisible();
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();
    await expect(page.getByText("Your stack didn't load.")).toHaveCount(0);

    // Back online, the waiting add goes out and the account is read again.
    mock.setConnection(true);
    mock.setReads(true);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByText(/can't be reached right now/)).toHaveCount(0);
    await expect.poll(() => mock.inserts.length).toBeGreaterThanOrEqual(2);
  });

  test("changes that reach the account go into the stored copy, so a reload that can't read it still shows them", async ({ page }) => {
    await signIn(page);
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS, liveRows: true });
    await page.goto('/stack');
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();

    await page.getByRole('button', { name: 'Add a holding' }).first().click();
    const add = page.getByRole('dialog', { name: 'Add a holding' });
    await add.getByLabel('Product').fill('Gold Buffalo');
    await add.getByRole('button', { name: 'Add to stack' }).click();
    await expect(add).toBeHidden();

    await page.locator('input[type="file"]').setInputFiles({
      name: 'bars.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Product,Metal,Oz per piece,Quantity,Price per piece\nSilver Bar 10 oz,silver,10,2,600\n'),
    });
    const sheet = page.getByRole('dialog', { name: 'Add from bars.csv' });
    await sheet.getByRole('button', { name: 'Add 1 to my stack' }).click();
    await expect(sheet).toBeHidden();

    await page.getByRole('button', { name: /American Silver Eagle/ }).click();
    const edit = page.getByRole('dialog', { name: 'Edit holding' });
    await edit.getByLabel('Quantity').fill('75');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toBeHidden();

    await page.getByRole('button', { name: /Gold Maple Leaf/ }).click();
    const remove = page.getByRole('dialog', { name: 'Edit holding' });
    await remove.getByRole('button', { name: 'Delete', exact: true }).click();
    await remove.getByRole('button', { name: 'Delete it' }).click();
    await expect(remove).toBeHidden();
    await expect(page.getByText(/saved in this browser and will reach your account/)).toHaveCount(0);

    mock.setReads(false);
    await page.reload();
    await expect(page.getByText(/Your account can't be reached right now, so this is your stack as of/)).toBeVisible();
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();
    await expect(page.getByText('Silver Bar 10 oz').first()).toBeVisible();
    await expect(page.getByText(/^75 × 1 oz/)).toBeVisible();
    await expect(page.getByText('Gold Maple Leaf')).toHaveCount(0);
  });

  test('a guest stack moved into an empty account shows when the read after fails, and leaves the browser once the account takes it', async ({ page }) => {
    await signIn(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e_guest_stack')) return;
      sessionStorage.setItem('e2e_guest_stack', '1');
      localStorage.setItem(
        'stacktracker_holdings',
        JSON.stringify([{ id: 'g1', metal: 'gold', type: 'Gold Buffalo', weight: 1, weightUnit: 'oz', quantity: 1, purchasePrice: 4100, purchaseDate: '2026-10-01', createdAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z' }]),
      );
    });
    const mock = await mockBackends(page, { liveRows: true, failReadsAfterUpsert: true });
    const guestStack = () => page.evaluate(() => JSON.parse(localStorage.getItem('stacktracker_holdings') || '[]').length);
    await page.goto('/stack');
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();
    await expect(page.getByText(/Your account can't be reached right now/)).toBeVisible();
    await expect(page.getByText(/you added before signing in/)).toHaveCount(0);
    expect(await guestStack()).toBe(0);

    // Still out of reach, a reload shows it from the stored copy.
    await page.reload();
    await expect(page.getByText(/Your account can't be reached right now/)).toBeVisible();
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();

    mock.setReads(true);
    await page.reload();
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();
    await expect(page.getByText(/can't be reached right now/)).toHaveCount(0);
    await expect(page.getByText(/you added before signing in/)).toHaveCount(0);
    expect(await guestStack()).toBe(0);
    expect(mock.inserts, 'moved once').toHaveLength(1);
  });

  test("a moved holding deleted before the account could be read again isn't offered or moved again", async ({ page }) => {
    await signIn(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e_guest_stack')) return;
      sessionStorage.setItem('e2e_guest_stack', '1');
      localStorage.setItem(
        'stacktracker_holdings',
        JSON.stringify([{ id: 'g1', metal: 'gold', type: 'Gold Buffalo', weight: 1, weightUnit: 'oz', quantity: 1, purchasePrice: 4100, purchaseDate: '2026-10-01', createdAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z' }]),
      );
    });
    const mock = await mockBackends(page, { liveRows: true, failReadsAfterUpsert: true });
    const guestStack = () => page.evaluate(() => JSON.parse(localStorage.getItem('stacktracker_holdings') || '[]').length);
    await page.goto('/stack');
    // The move lands and the read after it fails. Then they delete it, and the delete reaches the account.
    await expect(page.getByText(/Your account can't be reached right now/)).toBeVisible();
    await page.getByRole('button', { name: /Gold Buffalo/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit holding' });
    await editor.getByRole('button', { name: 'Delete', exact: true }).click();
    await editor.getByRole('button', { name: 'Delete it' }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByText(/saved in this browser and will reach your account/)).toHaveCount(0);

    mock.setReads(true);
    for (let i = 0; i < 2; i += 1) {
      await page.reload();
      await expect(page.getByText('Nothing in your stack yet')).toBeVisible();
      await expect(page.getByText(/you added before signing in/)).toHaveCount(0);
    }
    expect(await guestStack()).toBe(0);
    expect(mock.inserts, 'moved once, never again').toHaveLength(1);
  });

  test('holdings added from the browser stay in view when the read after the move fails, and leave the browser once the account takes them', async ({ page }) => {
    await signIn(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e_guest_stack')) return;
      sessionStorage.setItem('e2e_guest_stack', '1');
      localStorage.setItem(
        'stacktracker_holdings',
        JSON.stringify([{ id: 'g1', metal: 'gold', type: 'Gold Buffalo', weight: 1, weightUnit: 'oz', quantity: 1, purchasePrice: 4100, purchaseDate: '2026-10-01', createdAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z' }]),
      );
    });
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS, liveRows: true, failReadsAfterUpsert: true });
    const guestStack = () => page.evaluate(() => JSON.parse(localStorage.getItem('stacktracker_holdings') || '[]').length);
    await page.goto('/stack');
    await expect(page.getByText('This browser still has 1 holding you added before signing in.')).toBeVisible();
    await page.getByRole('button', { name: 'Add them to my account' }).click();
    await expect(page.getByText(/Your account can't be reached right now/)).toBeVisible();
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();
    await expect(page.getByText(/you added before signing in/)).toHaveCount(0);
    expect(await guestStack()).toBe(0);

    await page.reload();
    await expect(page.getByText(/Your account can't be reached right now/)).toBeVisible();
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();

    mock.setReads(true);
    await page.reload();
    await expect(page.getByText('Gold Buffalo').first()).toBeVisible();
    await expect(page.getByText(/can't be reached right now/)).toHaveCount(0);
    await expect(page.getByText(/you added before signing in/)).toHaveCount(0);
    expect(mock.inserts, 'moved once').toHaveLength(1);
  });

  test('a stack page left open overnight records the new day too', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-09T14:00:00Z') });
    await signIn(page);
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    const posts = () => mock.calls.filter((c) => c === 'POST /v1/snapshots').length;
    await page.goto('/stack');
    await expect(page.getByText('American Silver Eagle').first()).toBeVisible();
    await expect.poll(posts).toBe(1);

    // Later the same day, nothing more goes.
    await page.clock.fastForward('02:00:00');
    await page.waitForTimeout(500);
    expect(posts()).toBe(1);

    // The next morning, with the page still open, the new day's goes.
    await page.clock.fastForward('22:00:00');
    await expect.poll(posts).toBe(2);
    // The day is stored once the post is answered, a moment after it goes.
    await expect.poll(() => page.evaluate((id) => localStorage.getItem(`troystack_snapshot_${id}`), USER_ID)).toBe('2026-10-10');
  });

  test("the new day's snapshot reads the stack again first, so a holding added in the app overnight is in it", async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-09T14:00:00Z') });
    await signIn(page);
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS, liveRows: true });
    await page.goto('/stack');
    await expect.poll(() => mock.snapshots.length).toBe(1);
    expect(mock.snapshots[0].goldOz).toBe(1);

    // Late that night the iPhone app adds a 10 oz gold bar to the account.
    mock.addRow({ id: 'r9', user_id: USER_ID, metal: 'gold', type: 'Gold Bar 10 oz', weight: 10, weight_unit: 'oz', quantity: 1, purchase_price: 41000, purchase_date: '2026-10-09', notes: null, created_at: '2026-10-09T23:00:00Z', updated_at: '2026-10-09T23:00:00Z' });
    await page.clock.fastForward('24:00:00');
    await expect.poll(() => mock.snapshots.length).toBe(2);
    expect(mock.snapshots[1].goldOz).toBe(11);
    await expect(page.getByText('Gold Bar 10 oz').first()).toBeVisible();
  });

  test('an import being saved stays open until it lands, whatever tries to close it', async ({ page }) => {
    await signIn(page);
    const mock = await mockBackends(page);
    await page.goto('/stack');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'my-stack.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Product,Metal,Oz per piece,Quantity,Price per piece\nAmerican Silver Eagle,silver,1,20,38\nGold Maple Leaf,gold,1,1,4050\n'),
    });
    const sheet = page.getByRole('dialog', { name: 'Add from my-stack.csv' });
    mock.holdWrites();
    await sheet.getByRole('button', { name: 'Add 2 to my stack' }).click();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("Adding these to your stack. This closes once they're saved.")).toBeVisible();

    mock.releaseWrites();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();
    expect(mock.inserts).toHaveLength(1);
  });

  test("a stack left in a background tab overnight waits for fresh prices before the new day's snapshot", async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-09T14:00:00Z') });
    await signIn(page);
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    await page.goto('/stack');
    await expect.poll(() => mock.snapshots.length).toBe(1);
    expect(mock.snapshots[0].goldSpot).toBe(4180.8);

    // The tab goes into the background, where prices aren't read, and gold moves overnight.
    await setVisible(page, false);
    mock.setPrice('gold', 4400);
    await page.clock.fastForward('22:00:00');
    await page.waitForTimeout(500);
    expect(mock.snapshots, "nothing goes for the new day on the day before's prices").toHaveLength(1);

    // Back in view, prices are read within the minute and the new day's goes with them.
    await setVisible(page, true);
    await page.clock.fastForward('01:05');
    await expect.poll(() => mock.snapshots.length).toBe(2);
    expect(mock.snapshots[1].goldSpot).toBe(4400);
    await expect.poll(() => page.evaluate((id) => localStorage.getItem(`troystack_snapshot_${id}`), USER_ID)).toBe('2026-10-10');
  });

  test("no snapshot goes from the stored copy while the account can't be read", async ({ page }) => {
    await signIn(page);
    const copy = {
      savedAt: '2026-10-09T12:00:00.000Z',
      holdings: [
        { id: 'r1', metal: 'silver', type: 'American Silver Eagle', weight: 1, weightUnit: 'oz', quantity: 60, purchasePrice: 36.5, purchaseDate: '2026-02-11', createdAt: '2026-02-11T00:00:00Z', updatedAt: '2026-02-11T00:00:00Z' },
        { id: 'r2', metal: 'gold', type: 'Gold Maple Leaf', weight: 1, weightUnit: 'oz', quantity: 1, purchasePrice: 3480, purchaseDate: '2026-01-05', createdAt: '2026-01-05T00:00:00Z', updatedAt: '2026-01-05T00:00:00Z' },
      ],
    };
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`troystack_stack_copy_${USER_ID}`, JSON.stringify(copy)]);
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    mock.setReads(false);
    await page.goto('/stack');
    await expect(page.getByText(/Your account can't be reached right now/)).toBeVisible();
    await expect(page.getByText('American Silver Eagle').first()).toBeVisible();
    await page.waitForTimeout(1500);
    expect(mock.snapshots).toHaveLength(0);

    // Once the account is read, it goes.
    mock.setReads(true);
    await page.reload();
    await expect(page.getByText(/can't be reached right now/)).toHaveCount(0);
    await expect.poll(() => mock.snapshots.length).toBe(1);
  });

  test('a signed-in stack records its daily snapshot even when storage is blocked', async ({ page }) => {
    await signIn(page);
    await page.addInitScript(() => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (String(key).startsWith('troystack_snapshot_')) throw new DOMException('blocked', 'SecurityError');
        return get.call(this, key);
      };
    });
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    await page.goto('/stack');
    await expect(page.getByText('American Silver Eagle').first()).toBeVisible();
    await expect.poll(() => mock.calls.filter((c) => c === 'POST /v1/snapshots').length).toBe(1);
  });

  test("no snapshot is recorded while a metal in the stack has no price", async ({ page }) => {
    await signIn(page);
    const platinum = { ...SAMPLE_HOLDINGS[1], id: 'r3', metal: 'platinum', type: 'Platinum Maple Leaf', purchase_price: 1500 };
    const mock = await mockBackends(page, { holdings: [...SAMPLE_HOLDINGS, platinum], missingPrices: ['platinum'] });
    await page.goto('/stack');
    await expect(page.getByText('Platinum Maple Leaf').first()).toBeVisible();
    await page.waitForTimeout(1500);
    expect(mock.calls.filter((c) => c === 'POST /v1/snapshots')).toHaveLength(0);
    // The values wait too, rather than counting the platinum at $0.
    await expect(page.getByText("There's no live platinum price right now, so values that need it are on hold.")).toBeVisible();
    await expect(page.getByText('Waiting for prices').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('No price', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('$0.00')).toHaveCount(0);
  });

  test("a Gold account sees a way to retry when its stack history doesn't load", async ({ page }) => {
    await signIn(page);
    await mockBackends(page, { tier: 'gold', holdings: SAMPLE_HOLDINGS, failSnapshots: true });
    await page.goto('/stack');
    await expect(page.getByText("Your stack's history didn't load.")).toBeVisible();
    await expect(page.getByText(/history fills in a day at a time/)).toHaveCount(0);
  });

  test('signed in, it shows the same rows the app saved', async ({ page }) => {
    await signIn(page);
    await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    await page.goto('/stack');
    await expect(page.getByText('American Silver Eagle').first()).toBeVisible();
    await expect(page.getByText('Gold Maple Leaf').first()).toBeVisible();
    // 60 oz silver at $60.24 plus 1 oz gold at $4,180.80
    await expect(page.getByText('$7,795.20').filter({ visible: true }).first()).toBeVisible();
    await shot(page, 'stack-signed-in');
  });
});

test('back from checkout, Gold shows right away', async ({ page }) => {
  await signIn(page);
  await mockBackends(page);
  await page.goto('/settings?session_id=cs_test_e2e');
  await expect(page.getByText(/Gold is on/)).toBeVisible();
  await expect(page.getByText('Gold, free week')).toBeVisible();
  await expect(page).not.toHaveURL(/session_id/);
});

test('someone who had Gold before is welcomed back without a free week', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { verifyStatus: 'active' });
  await page.goto('/settings?session_id=cs_test_e2e');
  await expect(page.getByText('Gold is on. Thanks for coming back.')).toBeVisible();
  await expect(page.getByText(/free week has started/)).toHaveCount(0);
});

test("a plan refresh that can't reach the API says so", async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { failSync: true });
  await page.goto('/settings');
  await page.getByRole('button', { name: /Refresh my plan/ }).click();
  await expect(page.getByText("Your plan couldn't be checked just now. Try again in a minute.")).toBeVisible();
  await expect(page.getByText('Your plan is up to date.')).toHaveCount(0);
});

test('typing in the email and password sheet keeps the cursor in the field', async ({ page }) => {
  await signIn(page);
  await mockBackends(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: /Email and password/ }).click();
  const email = page.getByLabel('New email');
  await email.click();
  await page.keyboard.type('new@example.com', { delay: 20 });
  await expect(email).toHaveValue('new@example.com');
  await expect(email).toBeFocused();
});

test("a page saved before checkout doesn't take over the return from Stripe", async ({ page }) => {
  await signIn(page);
  await page.addInitScript(() => localStorage.setItem('stg_auth_next', JSON.stringify({ path: '/troy', at: Date.now() })));
  await mockBackends(page);
  await page.goto('/settings?session_id=cs_test_e2e');
  await expect(page.getByText(/Gold is on/)).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
});

test('a free account at its daily limit is told so, and no empty chat is left behind', async ({ page }) => {
  await signIn(page);
  const mock = await mockBackends(page, { chatLimitReached: true });
  await page.goto('/troy');
  await page.getByRole('textbox').fill('What moved silver today?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText("That's today's 3 free questions.")).toBeVisible();
  // The same words the app uses at the limit.
  await expect(page.getByText('Gold gives you 30 a day, and you can try it free for 7 days.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try Gold free for a week' })).toBeVisible();
  await expect.poll(() => mock.calls.filter((c) => c === 'DELETE /v1/troy/conversations/conv-new').length).toBe(1);
  await expect(page).toHaveURL(/\/troy$/);
});

test("a Gold account at its daily limit is told when they come back and isn't sold Gold", async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { tier: 'gold', chatLimitReached: true });
  await page.goto('/troy');
  await page.getByRole('textbox', { name: 'Message Troy' }).fill('What moved silver today?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText("That's today's 30 questions to Troy.")).toBeVisible();
  await expect(page.getByText(/They come back/)).toBeVisible();
  await expect(page.getByText(/free questions/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try Gold free for a week' })).toHaveCount(0);
});

/** Opens the chat list, which sits behind a button on a phone. */
async function openChatList(page: Page) {
  const toggle = page.getByRole('button', { name: 'Your chats' });
  if (await toggle.isVisible()) await toggle.click();
}

test("a saved chat can't be written to until it has loaded", async ({ page }) => {
  await signIn(page);
  const api = await mockBackends(page, { conversations: 2, holdChatLoads: true });
  await page.goto('/troy/c/conv-0');
  await expect(page.getByText('Loading this chat', { exact: true })).toBeVisible();
  const box = page.getByRole('textbox', { name: 'Message Troy' });
  await expect(box).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Questions to start with' })).toHaveCount(0);
  api.releaseChatLoads();
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
  await expect(box).toBeEnabled();
  await box.fill('And platinum?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Your stack is worth')).toBeVisible();
  await expect(page.getByText('And platinum?')).toBeVisible();
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
});

test('a chat started here is loaded again after visiting another one', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { conversations: 2 });
  await page.goto('/troy');
  await page.getByRole('textbox').fill('How is my stack doing?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/Your stack is worth/).first()).toBeVisible();
  await expect(page).toHaveURL(/\/troy\/c\/conv-new$/);

  await openChatList(page);
  await page.locator('li').getByRole('button', { name: 'Silver ratio', exact: true }).filter({ visible: true }).click();
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
  await expect(page.getByText('How is my stack doing?')).toHaveCount(0);

  await openChatList(page);
  await page.locator('li').getByRole('button', { name: 'New chat', exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/troy\/c\/conv-new$/);
  await expect(page.getByText('How is my stack doing?')).toBeVisible();
  await expect(page.getByText('Saved answer for conv-0.')).toHaveCount(0);
});

test("a chat whose delete doesn't go through stays put and says so", async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { conversations: 2, tier: 'gold', failDeletes: true });
  await page.goto('/troy/c/conv-0');
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
  await openChatList(page);
  await page.getByRole('button', { name: 'Delete Silver ratio' }).filter({ visible: true }).click();
  await expect(page.getByText("That chat couldn't be deleted. Check your connection and try again.")).toBeVisible();
  await expect(page).toHaveURL(/\/troy\/c\/conv-0$/);
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
  // The list is still open on a phone and always shown on a computer.
  await expect(page.locator('li').getByRole('button', { name: 'Silver ratio', exact: true }).filter({ visible: true })).toBeVisible();
});

test('signed-in free accounts see their three newest chats', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { conversations: 5 });
  await page.goto('/troy');
  if (test.info().project.name === 'iphone') await page.getByRole('button', { name: 'Your chats' }).click();
  await expect(page.getByText(/You have 5 chats with Troy/).filter({ visible: true }).first()).toBeVisible();
  await shot(page, 'troy-signed-in');
});

test('light theme holds up', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stacktracker_theme', 'light'));
  await mockBackends(page);
  await page.goto('/');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(page.getByText('$4,180.80').filter({ visible: true }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await shot(page, 'home-light');
});

test('starting one copy of an episode stops the other copy on the page', async ({ page }) => {
  // Audio can't load offline, so playing and pausing are stood in for.
  await page.addInitScript(() => {
    const playing = new WeakSet<HTMLMediaElement>();
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', {
      configurable: true,
      get(this: HTMLMediaElement) {
        return !playing.has(this);
      },
    });
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      playing.add(this);
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
      if (!playing.has(this)) return;
      playing.delete(this);
      this.dispatchEvent(new Event('pause'));
    };
  });
  await mockBackends(page);
  await page.goto('/');
  const plays = page.getByRole('button', { name: /^Play / });
  await expect(plays).toHaveCount(2);
  await plays.nth(0).click();
  await expect(page.getByRole('button', { name: /^Pause / })).toHaveCount(1);
  await page.getByRole('button', { name: /^Play / }).first().click();
  await expect(page.getByRole('button', { name: /^Pause / })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Play / })).toHaveCount(1);
});

// A tiny PNG, enough for the photo picker.
const PHOTO = { name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') };

test("a free account's receipt scan is counted once it finds metal, the way the app counts it", async ({ page }) => {
  await signIn(page);
  const api = await mockBackends(page);
  await page.goto('/troy');
  await page.locator('input[type="file"][accept="image/*"]').setInputFiles(PHOTO);
  await expect(page.getByText('1 oz Silver Eagle')).toBeVisible();
  const scan = api.calls.indexOf('POST /v1/scan-receipt');
  const count = api.calls.indexOf('POST /v1/increment-scan');
  expect(scan).toBeGreaterThanOrEqual(0);
  expect(count).toBeGreaterThan(scan);
  expect(api.calls.filter((c) => c === 'POST /v1/increment-scan')).toHaveLength(1);
});

test("a receipt scan whose count doesn't go through still shows what it found", async ({ page }) => {
  await signIn(page);
  const api = await mockBackends(page, { failScanCount: true });
  await page.goto('/troy');
  await page.locator('input[type="file"][accept="image/*"]').setInputFiles(PHOTO);
  await expect(page.getByRole('dialog', { name: 'Add from APMEX receipt' })).toBeVisible();
  await expect(page.getByText('1 oz Silver Eagle')).toBeVisible();
  expect(api.calls).toContain('POST /v1/increment-scan');
  await expect(page.getByText(/Receipt scans aren't available/)).toHaveCount(0);
});

test('a lifetime account can still reach billing and receipts', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { tier: 'lifetime' });
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: /Billing and receipts/ })).toBeVisible();
  await expect(page.getByText('Change plan or cancel')).toHaveCount(0);
});

async function pickChat(page: Page, title: string) {
  await openChatList(page);
  await page.locator('li').getByRole('button', { name: title, exact: true }).filter({ visible: true }).click();
}

test('going back to a chat while another one loads shows it again', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { conversations: 2 });
  await page.route(/\/v1\/troy\/conversations\/conv-1(\?|$)/, (route) => (route.request().method() === 'OPTIONS' ? route.fallback() : new Promise(() => undefined)));
  await page.goto('/troy/c/conv-0');
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
  await pickChat(page, 'Junk silver value');
  await expect(page.getByText('Loading this chat', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/troy\/c\/conv-0$/);
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
});

test("a Gold account whose plan didn't load isn't sold Gold again", async ({ page }) => {
  await signIn(page);
  const api = await mockBackends(page, { tier: 'gold', chatLimitReached: true });
  await page.route(/e2e\.supabase\.co\/rest\/v1\/profiles/, (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fallback()
      : route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ code: 'PGRST000', message: 'upstream unavailable' }) }),
  );
  await page.goto('/settings');
  await expect(page.getByText('Checking your plan')).toBeVisible();
  await expect(page.getByText('Try Gold free for a week')).toHaveCount(0);
  await page.goto('/troy');
  // A plan that isn't known isn't Free, so Troy shows no Free label to sell from.
  await expect(page.getByRole('heading', { name: 'Ask Troy anything' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Free plan, 3 a day' })).toHaveCount(0);
  // If the API turns a question away, the limit note sells nothing until the plan is known.
  await page.getByRole('textbox', { name: 'Message Troy' }).fill('What moved silver today?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText("That's today's 30 questions to Troy.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try Gold free for a week' })).toHaveCount(0);
  expect(api.calls).not.toContain('POST /v1/stripe/create-checkout-session');
});

test('an empty chat left by the daily limit goes once its delete goes through', async ({ page }) => {
  await signIn(page);
  const api = await mockBackends(page, { conversations: 3, chatLimitReached: true, failDeletesTimes: 1 });
  await page.goto('/troy');
  await page.getByRole('textbox', { name: 'Message Troy' }).fill('What moved silver today?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/today's 3 free questions/)).toBeVisible();
  await expect.poll(() => api.calls.filter((c) => c === 'DELETE /v1/troy/conversations/conv-new').length).toBe(2);
  await openChatList(page);
  await expect(page.locator('li').getByRole('button', { name: 'New chat', exact: true }).filter({ visible: true })).toHaveCount(0);
});

test("a sign-out that can't reach the server still signs this browser out", async ({ page }) => {
  await signIn(page, { once: true });
  await mockBackends(page);
  await page.route(/e2e\.supabase\.co\/auth\/v1\/logout/, (route) => (route.request().method() === 'OPTIONS' ? route.fallback() : route.abort('internetdisconnected')));
  await page.goto('/settings');
  await page.locator('section').getByRole('button', { name: 'Sign out' }).click();
  // The page starts over once the stored session is gone.
  await Promise.all([page.waitForEvent('load'), page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out', exact: true }).click()]);
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sb-')).length)).toBe(0);
  await page.goto('/settings');
  await expect(page.getByText('Sign in or make a free account')).toBeVisible();
});

test('opening another chat while a new one is being made keeps you there', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { conversations: 2 });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await page.route(/\/v1\/troy\/conversations$/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await gate;
    return route.fallback();
  });
  await page.goto('/troy');
  await page.getByRole('textbox', { name: 'Message Troy' }).fill('How is my stack doing?');
  await page.getByRole('button', { name: 'Send' }).click();
  await pickChat(page, 'Silver ratio');
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
  release();
  await openChatList(page);
  await expect(page.locator('li').getByRole('button', { name: 'New chat', exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page).toHaveURL(/\/troy\/c\/conv-0$/);
  await expect(page.getByText(/Your stack is worth/)).toHaveCount(0);
});

test('Escape closes only the top sheet, and the page scrolls again after the last', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await signIn(page);
  await mockBackends(page, { conversations: 5 });
  await page.goto('/troy');
  await page.getByRole('button', { name: 'Your chats' }).click();
  await page.getByRole('dialog', { name: 'Your chats' }).getByRole('button', { name: 'See Gold' }).click();
  await expect(page.getByRole('dialog', { name: /Try Gold free for a week/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: /Try Gold free for a week/ })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Your chats' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
});

test('a chat already deleted in the app leaves the list without an error', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { conversations: 2, tier: 'gold', deletesGone: true });
  await page.goto('/troy/c/conv-0');
  await expect(page.getByText('Saved answer for conv-0.')).toBeVisible();
  await openChatList(page);
  await page.getByRole('button', { name: 'Delete Silver ratio' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/troy$/);
  await expect(page.getByText("That chat couldn't be deleted.", { exact: false })).toHaveCount(0);
});

test.describe('prices that stop updating', () => {
  test('are called out of date after a few minutes without a good read, values wait, and a retry brings them back', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-09T14:00:00Z') });
    await signIn(page);
    const mock = await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    const reads = () => mock.calls.filter((c) => c === 'GET /v1/prices').length;
    const ticker = page.getByLabel('Live spot prices').filter({ visible: true });
    await page.goto('/stack');
    await expect(page.getByText('$7,795.20').first()).toBeVisible();
    await expect(ticker.getByText('$4,180.80')).toBeVisible();

    // The feed goes down. A refresh or two that fails doesn't take prices off the page.
    mock.setPricesUp(false);
    const before = reads();
    await page.clock.fastForward('01:05');
    await expect.poll(reads).toBeGreaterThanOrEqual(before + 2);
    await expect(page.getByText('$7,795.20').first()).toBeVisible();
    await expect(page.getByText(/haven't updated since/)).toHaveCount(0);

    // A few minutes on, they're out of date, and nothing is valued with them.
    await page.clock.fastForward('03:00');
    const notice = "Prices haven't updated since 10:00 AM ET, so values that need them are on hold.";
    await expect(page.getByText(notice)).toBeVisible();
    await expect(page.getByText('Waiting for prices').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('$7,795.20')).toHaveCount(0);
    await expect(ticker.getByRole('button', { name: 'Prices out of date, tap to retry' })).toBeVisible();
    await expect(ticker.getByText('$4,180.80')).toHaveCount(0);
    await goInApp(page, '/tools/melt');
    await expect(page.getByText(notice)).toBeVisible();
    await expect(page.getByText('No price', { exact: true }).filter({ visible: true }).first()).toBeVisible();

    // The feed is back, and trying again brings the prices back.
    mock.setPricesUp(true);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(notice)).toHaveCount(0);
    await expect(ticker.getByText('$4,180.80')).toBeVisible();
    await goInApp(page, '/stack');
    await expect(page.getByText('$7,795.20').first()).toBeVisible();
  });

  test('offline, they go out of date on time with nothing else happening, the price bar and the page agree, and they come back with the connection', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-09T14:00:00Z') });
    await mockBackends(page);
    const ticker = page.getByLabel('Live spot prices').filter({ visible: true });
    const main = page.locator('main');
    await page.goto('/tools/melt');
    await expect(ticker.getByText('$4,180.80')).toBeVisible();
    await expect(main.getByText('$4,180.80')).toHaveCount(3);

    // The connection drops. The next refresh waits for it, and a minute on the prices still count.
    await page.context().setOffline(true);
    await page.clock.fastForward('01:05');
    await expect(main.getByText('$4,180.80')).toHaveCount(3);

    // Ten minutes on, nothing has answered, and both say so without a click or a reload.
    await page.clock.fastForward('09:00');
    const notice = "Prices haven't updated since 10:00 AM ET, so values that need them are on hold.";
    await expect(ticker.getByRole('button', { name: 'Prices out of date, tap to retry' })).toBeVisible();
    await expect(ticker.getByText('$4,180.80')).toHaveCount(0);
    await expect(main.getByText(notice)).toBeVisible();
    await expect(main.getByText('No price', { exact: true })).toHaveCount(3);
    await expect(main.getByText('$4,180.80')).toHaveCount(0);

    // The connection is back, and so are the prices, with nothing to tap.
    await page.context().setOffline(false);
    await expect(ticker.getByText('$4,180.80')).toBeVisible();
    await expect(main.getByText('$4,180.80')).toHaveCount(3);
    await expect(main.getByText(notice)).toHaveCount(0);
  });

  test('back in view after a few minutes, values show as loading until the new read lands, not as No price', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-09T14:00:00Z') });
    await signIn(page);
    await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    const ticker = page.getByLabel('Live spot prices').filter({ visible: true });
    const main = page.locator('main');
    await page.goto('/tools/melt');
    await expect(main.getByText('$4,180.80')).toHaveCount(3);

    // The tab sits in the background past the live window, and the read on coming back is slow.
    await setVisible(page, false);
    await page.clock.fastForward('04:00');
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => url.pathname === '/v1/prices',
      async (route) => {
        if (route.request().method() === 'GET') await held;
        return route.fallback();
      },
    );
    await setVisible(page, true);
    await expect(main.getByText('...', { exact: true })).toHaveCount(3);
    await expect(main.getByText('No price', { exact: true })).toHaveCount(0);
    await expect(main.getByText(/haven't updated since/)).toHaveCount(0);
    await expect(ticker.getByRole('button', { name: /tap to retry/ })).toHaveCount(0);

    // The other tools and the stack wait the same way.
    await goInApp(page, '/tools/junk-silver');
    await expect(main.getByText('...', { exact: true }).first()).toBeVisible();
    await goInApp(page, '/tools/ratio');
    await expect(main.getByText('...', { exact: true }).first()).toBeVisible();
    await goInApp(page, '/tools/stacking-history');
    await expect(main.getByText('Worth today')).toBeVisible();
    await expect(main.getByText('...', { exact: true }).first()).toBeVisible();
    await goInApp(page, '/stack');
    await expect(main.getByText('American Silver Eagle').first()).toBeVisible();
    for (const path of ['/tools/junk-silver', '/tools/ratio', '/tools/stacking-history', '/stack']) {
      await goInApp(page, path);
      await expect(main.getByText('No price', { exact: true }), path).toHaveCount(0);
      await expect(main.getByText(/haven't updated since/), path).toHaveCount(0);
    }

    release();
    await expect(main.getByText('$7,795.20').first()).toBeVisible();
    await goInApp(page, '/tools/melt');
    await expect(main.getByText('$4,180.80')).toHaveCount(3);
  });
});

test.describe('prices that are missing', () => {
  test("the melt and junk silver calculators say so instead of showing $0.00, and offer to try again", async ({ page }) => {
    const mock = await mockBackends(page, { failPrices: true });
    await page.goto('/tools/melt');
    await expect(page.getByText("Live prices didn't load, so values that need them are on hold.")).toBeVisible();
    await expect(page.getByText('No price', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('$0.00')).toHaveCount(0);
    const before = mock.calls.filter((c) => c === 'GET /v1/prices').length;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => mock.calls.filter((c) => c === 'GET /v1/prices').length).toBeGreaterThan(before);

    await page.goto('/tools/junk-silver');
    await expect(page.getByText("Live prices didn't load, so values that need them are on hold.")).toBeVisible();
    // The face value can be $0.00, since it isn't a price. The melt value, both per-face figures and spot say there's none.
    await expect(page.getByText('No price', { exact: true }).filter({ visible: true })).toHaveCount(4);
  });

  test("the stacking tool has no value for today without a live price, and offers to try again", async ({ page }) => {
    const mock = await mockBackends(page, { failPrices: true });
    await page.goto('/tools/stacking-history');
    await expect(page.getByText('Worth today')).toBeVisible();
    await expect(page.getByText('No price', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Live prices didn't load, so values that need them are on hold.")).toBeVisible();
    // No gain is shown from an old sample.
    await expect(page.getByText(/ on \$[\d,]+ put in/)).toHaveCount(0);
    await expect(page.getByText(/through the first of this month/)).toBeVisible();
    const before = mock.calls.filter((c) => c === 'GET /v1/prices').length;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => mock.calls.filter((c) => c === 'GET /v1/prices').length).toBeGreaterThan(before);
  });

  test("the stacking tool says which metal has no live price", async ({ page }) => {
    await mockBackends(page, { missingPrices: ['silver'] });
    await page.goto('/tools/stacking-history');
    await expect(page.getByText("There's no live silver price right now, so values that need it are on hold.")).toBeVisible();
    await expect(page.getByText('No price', { exact: true }).filter({ visible: true })).toBeVisible();
  });

  test('a metal the feed leaves out reads as no price on the home page and its price page', async ({ page }) => {
    await mockBackends(page, { missingPrices: ['palladium'] });
    await page.goto('/');
    await expect(page.getByText('No price right now')).toBeVisible();
    await page.goto('/prices/palladium');
    await expect(page.getByText("There's no live palladium price right now.")).toBeVisible();
  });
});

test("the sidebar doesn't call an account Free or offer the free week while its plan can't be read", async ({ page }, info) => {
  test.skip(info.project.name === 'iphone', 'The sidebar is part of the desktop layout');
  await signIn(page);
  await mockBackends(page, { failProfileRead: true });
  await page.goto('/');
  const sidebar = page.locator('aside');
  await expect(sidebar.getByText('stacker@example.com')).toBeVisible();
  await expect(sidebar.getByText('Free', { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText('Alerts, widgets and Troy on your lock screen.')).toBeVisible();
  await expect(sidebar.getByText(/free week/)).toHaveCount(0);
});

test.describe('the policies without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  for (const [path, heading, line] of [
    ['/privacy', 'Privacy Policy', 'on the web at troystack.com'],
    ['/terms', 'Terms of Service', 'These terms govern your use of TroyStack'],
  ] as const) {
    test(`${path} carries its full text in the HTML and fits the screen`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.getByText(line).first()).toBeVisible();
      // The privacy table is 640 pixels wide, and only its own box may scroll.
      const right = await page.locator('article').evaluate((el) => el.getBoundingClientRect().right);
      expect(right).toBeLessThanOrEqual(390);
    });
  }
});

test.describe('the home page without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('carries its heading, the tools and every plan in the HTML and fits the screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Your gold and silver, valued live, with Troy on call' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add your first coin' })).toHaveAttribute('href', '/stack?add=1');
    await expect(page.getByRole('link', { name: /Melt value/ })).toHaveAttribute('href', '/tools/melt');
    await expect(page.getByText('Plans are $39.99 a year, $4.99 a month, $99.99 once.', { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See Gold' })).toHaveAttribute('href', '/gold');
    const text = await page.locator('body').innerText();
    expect(text).not.toContain('\u2014');
    // No price is written into the page, since it would be stale by the next deploy.
    expect(text).not.toMatch(/\$\d{2},?\d{3}/);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
  });
});

// Serves matching pages with the given robots tag in place of any the build
// wrote, so a page never carries two.
async function serveRobotsTag(page: Page, match: (u: URL) => boolean, content: string) {
  await page.route(match, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/\s*<meta name="robots"[^>]*>/g, '')
      .replace('</head>', `<meta name="robots" content="${content}" /></head>`);
    await route.fulfill({ response, body });
  });
}

// The server's robots tag stands while a Signal item loads and when a load
// fails for a reason that may pass. Only a 404 is noindex. An in-app move gets
// the tag the server sent with the first page, never the last page's.
test('a Signal item keeps the server\'s robots tag while it loads or fails and writes noindex on a 404', async ({ page }) => {
  await mockBackends(page);
  const robots = page.locator('meta[name="robots"]');
  // Stands in for the tag the server writes into a Signal item's page, which
  // the preview build doesn't do.
  await serveRobotsTag(page, (u) => u.pathname.startsWith('/signal/'), 'server');

  // Nothing touches the server's tag while the item loads. Once it loads, the
  // item writes its own.
  const held = await holdRequests(page, (u) => u.pathname.startsWith('/v1/stack-signal/evening'));
  await page.goto('/signal/evening-signal-2026-10-08');
  await expect.poll(() => held.seen.length).toBeGreaterThan(0);
  await expect(robots).toHaveAttribute('content', 'server');
  held.release();
  await expect(robots).not.toHaveAttribute('content', 'server');

  // A 429 or 500 is a bad moment, not a missing page, so a crawler that hits
  // one doesn't drop a recap from the index. The page asks twice before it
  // gives up, so the check waits for both asks.
  for (const status of [429, 500]) {
    const asks: string[] = [];
    await page.route(
      (u) => u.pathname === `/v1/stack-signal/flaky-${status}`,
      (route) => {
        asks.push(route.request().url());
        return route.fulfill({ status, contentType: 'application/json', body: '{}' });
      },
    );
    await page.goto(`/signal/flaky-${status}`);
    await expect.poll(() => asks.length, { timeout: 15_000 }).toBe(2);
    await expect(page.getByText("This piece didn't load.")).toBeVisible();
    await expect(robots).toHaveAttribute('content', 'server');
  }

  await page.route(
    (u) => u.pathname.startsWith('/v1/stack-signal/missing'),
    (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not found"}' }),
  );
  await page.evaluate(() => {
    history.pushState({}, '', '/signal/missing-item');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByText("That piece isn't here anymore")).toBeVisible({ timeout: 15_000 });
  await expect(robots).toHaveAttribute('content', 'noindex, follow');

  // Moving in the app from that 404 to a failed item drops the 404's noindex.
  // The server only sent a tag for the first page, so this page gets none.
  const asks: string[] = [];
  await page.route(
    (u) => u.pathname === '/v1/stack-signal/flaky-moved',
    (route) => {
      asks.push(route.request().url());
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    },
  );
  await page.evaluate(() => {
    history.pushState({}, '', '/signal/flaky-moved');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect.poll(() => asks.length, { timeout: 15_000 }).toBe(2);
  await expect(page.getByText("This piece didn't load.")).toBeVisible();
  await expect(robots).toHaveCount(0);

  // Back on the first page's path, the server's tag comes back.
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/signal\/flaky-500$/);
  await expect(page.getByText("This piece didn't load.")).toBeVisible({ timeout: 15_000 });
  await expect(robots).toHaveAttribute('content', 'server');
});

// A first page the server sent as noindex, like a missing page, doesn't hand
// its tag to a Signal item opened in the app whose load fails.
test('a failed Signal item opened in the app drops a noindex the first page came with', async ({ page }) => {
  await mockBackends(page);
  const robots = page.locator('meta[name="robots"]');
  await serveRobotsTag(page, (u) => u.pathname === '/no-such-page', 'noindex, follow');
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: "That page isn't here" })).toBeVisible();
  await expect(robots).toHaveCount(1);
  await expect(robots).toHaveAttribute('content', 'noindex, follow');

  const asks: string[] = [];
  await page.route(
    (u) => u.pathname === '/v1/stack-signal/flaky-after-404',
    (route) => {
      asks.push(route.request().url());
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    },
  );
  await page.evaluate(() => {
    history.pushState({}, '', '/signal/flaky-after-404');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect.poll(() => asks.length, { timeout: 15_000 }).toBe(2);
  await expect(page.getByText("This piece didn't load.")).toBeVisible();
  await expect(robots).toHaveCount(0);
});

// The policies say where each app really is: Android is in testing and sells no plan yet.
test('privacy and terms describe Android as it is today', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByText('as an Android app in testing on Google Play')).toBeVisible();
  await page.goto('/terms');
  await expect(page.getByText('via Google Play once the Android app sells them')).toBeVisible();
  await expect(page.getByText('Google Play on Android, and the web')).toHaveCount(0);
});

// Links from the old troystack.com, like /privacy#third-party-services, land on their section.
test('the privacy policy keeps the old section anchors', async ({ page }) => {
  await page.goto('/privacy#third-party-services');
  await expect(page.locator('#third-party-services')).toHaveText('3. Third-party services we use');
  for (const id of ['information-we-collect', 'your-rights', 'contact']) {
    await expect(page.locator(`#${id}`)).toHaveCount(1);
  }
});

// A link inside the app to /privacy#section lands on the section, not the top.
test('an in-app move to a privacy section scrolls to it', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByRole('link', { name: 'Privacy Policy' }).first()).toBeVisible();
  await page.evaluate(() => {
    history.pushState({}, '', '/privacy#contact');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('#contact')).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // The heading clears the sticky top bar instead of hiding under it.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const bar = [...document.querySelectorAll('div.sticky')].find((d) => getComputedStyle(d).display !== 'none')!;
        return document.getElementById('contact')!.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
      }),
    )
    .toBeGreaterThanOrEqual(0);
});

test('the build writes privacy, terms and the calculator and lists them on troystack.com', async ({ request }) => {
  for (const file of ['privacy.html', 'terms.html', 'calculator.html']) {
    expect(existsSync(new URL(`../dist/${file}`, import.meta.url)), file).toBe(true);
  }
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const path of ['/', '/privacy', '/terms', '/signal', '/calculator', '/speculation', '/coins/mercury-dime']) {
    expect(sitemap).toContain(`<loc>https://troystack.com${path}</loc>`);
  }
  expect(sitemap).not.toContain('troystack.ai');
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Sitemap: https://troystack.com/sitemap.xml');
  expect(robots).not.toContain('signal-sitemap');
  const home = await (await request.get('/')).text();
  expect(home).toContain('<link rel="canonical" href="https://troystack.com/" />');
  expect(home).not.toMatch(/https:\/\/troystack\.ai/);
});

test.describe('the purchasing power calculator', () => {
  test('values a shared stack at live spot and against 1971', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/calculator?gold=1&silver=100');
    await expect(page.locator('#calc-gold')).toHaveValue('1');
    await expect(page.locator('#calc-silver')).toHaveValue('100');
    // 1 oz at $4,180.80 and 100 oz at $60.24.
    await expect(page.getByText('$10,204.80', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('barrels of oil').locator('..')).toContainText('146');
    await expect(page.getByText('$164.00', { exact: true })).toBeVisible();
    await expect(page.getByText('Live spot. Gold $4,181/oz, silver $60/oz.')).toBeVisible();
    // The shared line names both metals, since its barrels count both.
    const post = new URL((await page.getByRole('link', { name: 'Post on X' }).getAttribute('href'))!);
    expect(post.searchParams.get('text')).toContain('My 1.00 oz gold and 100 oz silver stack buys 146 barrels of oil today.');
  });

  test('keeps what was typed in the address, so the link opens the same stack', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/calculator');
    await expect(page.getByText('Enter an amount of gold or silver to start.')).toBeVisible();
    await page.locator('#calc-silver').fill('50');
    await expect(page).toHaveURL(/\/calculator\?silver=50$/);
    await expect(page.getByText('$3,012.00', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('oz of gold, if swapped')).toBeVisible();
  });

  test('reads a mistyped link as the amount it values, and shows that amount', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/calculator?gold=2abc&silver=-5');
    await expect(page.locator('#calc-gold')).toHaveValue('2');
    await expect(page.locator('#calc-silver')).toHaveValue('');
    await expect(page.getByText('$8,361.60', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('oz of silver, if swapped')).toBeVisible();
  });

  test('names the ounces it valued, fractions included', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/calculator?gold=10.5');
    // 10.5 oz at $4,180.80.
    await expect(page.getByText('10.5 oz gold is $43,898.40')).toBeVisible();
    const post = new URL((await page.getByRole('link', { name: 'Post on X' }).getAttribute('href'))!);
    expect(post.searchParams.get('text')).toContain('My 10.5 oz gold stack buys');
    await page.locator('#calc-gold').fill('0.001');
    await expect(page.getByText('0.001 oz gold is $4.18')).toBeVisible();
  });

  test("shows no value from a price that isn't live", async ({ page }) => {
    await mockBackends(page, { missingPrices: ['silver'] });
    await page.goto('/calculator?gold=1');
    await expect(page.getByText("There's no live silver price right now, so values that need it are on hold.")).toBeVisible();
    await expect(page.getByText('No price', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('The 1971 comparison')).toHaveCount(0);
  });
});

test.describe('the price targets page', () => {
  test('values a shared scenario against live spot', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/speculation?gold=1&silver=100&goldTarget=10000&silverTarget=250');
    await expect(page.locator('#spec-gold')).toHaveValue('1');
    await expect(page.locator('#spec-goldTarget')).toHaveValue('10000');
    // 1 oz at $4,180.80 and 100 oz at $60.24 today, 1 at $10,000 and 100 at $250 then.
    await expect(page.getByText('$10,204.80', { exact: true })).toBeVisible();
    await expect(page.getByText('$35,000.00', { exact: true })).toBeVisible();
    await expect(page.getByText('+$24,795.20 (+243.0%)')).toBeVisible();
    await expect(page.getByText("Gold would have to rise 139% from today's spot.", { exact: false })).toBeVisible();
    await expect(page.getByText('barrels of oil').locator('..')).toContainText('500');
    await expect(page.getByRole('group', { name: 'Gold target, USD per oz, quick picks' }).getByRole('button', { name: '$10,000' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('keeps the scenario in the address and holds a metal with no target at spot', async ({ page }) => {
    await mockBackends(page);
    await page.goto('/speculation');
    await expect(page.getByText('Enter your gold or silver to start.')).toBeVisible();
    await page.locator('#spec-gold').fill('2');
    await page.locator('#spec-silver').fill('10');
    await expect(page.getByText('Set a target price for a metal you hold.')).toBeVisible();
    await page.getByRole('group', { name: 'Gold target, USD per oz, quick picks' }).getByRole('button', { name: '$5,000' }).click();
    await expect(page).toHaveURL(/\/speculation\?gold=2&silver=10&goldTarget=5000$/);
    // 2 at $5,000 and 10 silver held at $60.24.
    await expect(page.getByText('$10,602.40', { exact: true })).toBeVisible();
    await expect(page.getByText('No target, so it stays at spot.')).toBeVisible();
  });

  test("values nothing from a price that isn't live", async ({ page }) => {
    await mockBackends(page, { missingPrices: ['silver'] });
    await page.goto('/speculation?gold=1&silver=10&goldTarget=5000');
    await expect(page.getByText("There's no live silver price right now, so values that need it are on hold.")).toBeVisible();
    await expect(page.getByText('Value at your targets')).toHaveCount(0);
  });

  test('names a target field by its label alone, and says nothing of a price for a metal not held', async ({ page }) => {
    await mockBackends(page, { missingPrices: ['silver'] });
    await page.goto('/speculation?gold=1&goldTarget=5000');
    await expect(page.getByLabel('Gold target, USD per oz', { exact: true })).toHaveValue('5000');
    await expect(page.getByText('$5,000.00', { exact: true })).toBeVisible();
    await expect(page.getByText(/no live silver price/)).toHaveCount(0);
  });
});
