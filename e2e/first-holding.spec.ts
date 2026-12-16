import { expect, test, type Page } from '@playwright/test';
import { mockBackends, SAMPLE_HOLDINGS, signIn } from './mock';

// The free week, offered once right after an account's first holding
// (ideas item 7). Gold accounts, guests and stacks that already had
// holdings never see it.

const SHOTS = process.env.E2E_SCREENS === '1';

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `e2e/screens/${test.info().project.name}-${name}.png`, fullPage: true });
}

const CARD = 'Your stack is live. See what Gold adds to it.';

async function addFirstCoin(page: Page) {
  await page.goto('/stack?add=1&coin=american-gold-eagle');
  const dialog = page.getByRole('dialog', { name: 'Add a holding' });
  await expect(dialog.getByLabel('Product')).toHaveValue('American Gold Eagle (1 oz)');
  await dialog.getByRole('button', { name: 'Add to stack' }).click();
  await expect(dialog).toBeHidden();
}

test.describe('free week after the first holding', () => {
  test('a free account sees it once after its first holding, and it opens the plans', async ({ page }) => {
    await mockBackends(page, { holdings: [], liveRows: true });
    await signIn(page);
    await addFirstCoin(page);
    const card = page.getByRole('region', { name: 'Gold free week' });
    await expect(card.getByText(CARD)).toBeVisible();
    await shot(page, 'stack-first-holding-offer');
    await card.getByRole('button', { name: 'Try Gold' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText(/Gold adds its value history day by day/)).toBeVisible();
    await shot(page, 'stack-first-holding-sheet');
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await page.reload();
    await expect(page.getByText('Total value')).toBeVisible();
    await expect(page.getByText(CARD)).toBeHidden();
  });

  test('putting it away keeps it away', async ({ page }) => {
    await mockBackends(page, { holdings: [], liveRows: true });
    await signIn(page);
    await addFirstCoin(page);
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByText(CARD)).toBeHidden();
    await page.reload();
    await expect(page.getByText('Total value')).toBeVisible();
    await expect(page.getByText(CARD)).toBeHidden();
  });

  test('a Gold account never sees it', async ({ page }) => {
    await mockBackends(page, { holdings: [], tier: 'gold' });
    await signIn(page);
    await addFirstCoin(page);
    await expect(page.getByText('Total value')).toBeVisible();
    await expect(page.getByText(CARD)).toBeHidden();
  });

  test('a stack that already had holdings never sees it', async ({ page }) => {
    await mockBackends(page, { holdings: SAMPLE_HOLDINGS });
    await signIn(page);
    await addFirstCoin(page);
    await expect(page.getByText(CARD)).toBeHidden();
  });

  test('emptying a stack that had holdings and adding again never brings it', async ({ page }) => {
    await mockBackends(page, { holdings: [SAMPLE_HOLDINGS[1]], liveRows: true });
    await signIn(page);
    await page.goto('/stack');
    await page.getByText('Gold Maple Leaf').click();
    const editor = page.getByRole('dialog');
    await editor.getByRole('button', { name: 'Delete', exact: true }).click();
    await editor.getByRole('button', { name: 'Delete it' }).click();
    await expect(page.getByText('Nothing in your stack yet')).toBeVisible();
    await addFirstCoin(page);
    await expect(page.getByText('American Gold Eagle (1 oz)')).toBeVisible();
    await expect(page.getByText(CARD)).toBeHidden();
  });

  test('an add before the stack has read back is not taken as the first', async ({ page }) => {
    await mockBackends(page, { holdings: SAMPLE_HOLDINGS, failHoldingsRead: true });
    await signIn(page);
    await addFirstCoin(page);
    await expect(page.getByText('American Gold Eagle (1 oz)')).toBeVisible();
    await expect(page.getByText(CARD)).toBeHidden();
  });

  test('a guest gets the free account banner, not the free week', async ({ page }) => {
    await mockBackends(page);
    await addFirstCoin(page);
    await expect(page.getByText(/Saved in this browser only/)).toBeVisible();
    await expect(page.getByText(CARD)).toBeHidden();
  });
});
