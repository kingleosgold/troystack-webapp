import { expect, test } from '@playwright/test';
import { mockBackends, signIn, USER_ID } from './mock';

// My Stack's Report button prints a plain report of the stack, and printing
// shows only that report, so "Save as PDF" makes a clean file.

function row(id: string, metal: 'gold' | 'silver', type: string, quantity: number, price: number) {
  return {
    id,
    user_id: USER_ID,
    metal,
    type,
    weight: 1,
    weight_unit: 'oz',
    quantity,
    purchase_price: price,
    purchase_date: '2026-09-01',
    notes: null,
    created_at: '2026-09-01T12:00:00Z',
    updated_at: '2026-09-01T12:00:00Z',
  };
}

test('printing My Stack shows only the stack report, with every holding on it', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, {
    holdings: [row('r-1', 'gold', 'American Gold Eagle', 2, 2500), row('r-2', 'silver', 'Silver Maple Leaf', 25, 32)],
    liveRows: true,
  });
  await page.goto('/stack');
  const report = page.locator('.print-report');
  await expect(page.getByRole('button', { name: 'Print or save a PDF report' })).toBeVisible();
  // Hidden on screen.
  await expect(report).toBeHidden();

  await page.emulateMedia({ media: 'print' });
  await expect(report).toBeVisible();
  await expect(page.locator('#root')).toBeHidden();
  await expect(report.getByRole('heading', { name: 'Stack report' })).toBeVisible();
  await expect(report).toContainText('American Gold Eagle');
  await expect(report).toContainText('Silver Maple Leaf');
  await expect(report).toContainText('Not financial advice.');
  const text = (await report.textContent()) ?? '';
  expect(text).not.toContain('\u2014');
  expect(text).not.toContain('NaN');
});

test('the report waits until the stack has holdings', async ({ page }) => {
  await signIn(page);
  await mockBackends(page, { holdings: [], liveRows: true });
  await page.goto('/stack');
  await expect(page.getByText('Nothing in your stack yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print or save a PDF report' })).toHaveCount(0);
  await expect(page.locator('.print-report')).toHaveCount(0);
});
