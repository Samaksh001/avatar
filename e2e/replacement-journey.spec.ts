import { test, expect, type Page } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginAs } from './fixtures/auth';
import { ALPHA_ONLY } from './fixtures/testUsers';

const evidenceFile = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'files', 'test-evidence.jpg');

async function gotoReplacementModule(page: Page, firmLabel: string) {
  await page.goto('/replacement-management');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: firmLabel });
  await expect(page.getByPlaceholder('Search reference, customer, phone, serial…')).toBeVisible();
}

test('Replacement journey: claim -> approval -> dispatch -> evidence -> parcel/handoff -> code-verified receipt -> closure -> history', async ({ page }) => {
  const stamp = Date.now();
  const customerName = `E2E Replacement Customer ${stamp}`;
  const productName = `E2E Replacement Product ${stamp}`;

  await loginAs(page, ALPHA_ONLY);
  await gotoReplacementModule(page, ALPHA_ONLY.firmAccess[0]);

  await page.getByRole('button', { name: '+ Direct request' }).click();
  await page.getByRole('heading', { name: 'Direct replacement request' }).waitFor();
  await page.locator('label', { hasText: 'Customer name *' }).locator('input').fill(customerName);
  await page.locator('label', { hasText: 'Avatar product *' }).locator('input').fill(productName);
  await page.locator('label', { hasText: 'Reason *' }).locator('input').fill('E2E: unit dead on arrival, customer reports no power at all.');
  await page.getByRole('button', { name: 'Create replacement case' }).click();

  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill(customerName);
  const row = page.getByRole('row', { name: new RegExp(customerName) });
  await expect(row).toBeVisible();
  await row.click();
  const referenceLocator = page.locator('.text-lg.font-semibold', { hasText: /^RC-/ });
  await expect(referenceLocator).toBeVisible();
  const reference = (await referenceLocator.textContent())?.trim() || '';
  expect(reference).toMatch(/^RC-\d{4}-\d+$/);

  await expect(page.getByText('No evidence uploaded yet.')).toBeVisible();
  await page.locator('label:has-text("Attach") input[type="file"]').setInputFiles(evidenceFile);
  await expect(page.getByText('No evidence uploaded yet.')).toHaveCount(0);
  await expect(page.locator('a', { hasText: 'test-evidence.jpg' })).toBeVisible();

  const moveSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Move…' }) }).first();
  await moveSelect.selectOption('Under review');
  await expect(page.getByText('Replacement moved to Under review.')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept('1'));
  await moveSelect.selectOption('Approved');
  await expect(page.getByText('Replacement moved to Approved.')).toBeVisible();

  page.once('dialog', (dialog) => void dialog.accept(`E2E-COURIER-${stamp}`));
  await moveSelect.selectOption('Dispatched');
  await expect(page.getByText('Replacement moved to Dispatched.')).toBeVisible();

  await page.getByRole('button', { name: '+ New parcel' }).click();
  await page.locator('label', { hasText: 'Pickup / holding location *' }).locator('input').fill('E2E Retailer Pickup Point');
  await page.getByRole('button', { name: 'Create parcel' }).click();
  const parcelNotice = page.getByText(/Parcel created — code /);
  await expect(parcelNotice).toBeVisible();
  const noticeText = (await parcelNotice.textContent()) || '';
  const codeMatch = noticeText.match(/code ([A-Za-z0-9-]+)\./);
  expect(codeMatch, `could not find a real parcel code in notice: ${noticeText}`).toBeTruthy();
  const parcelCode = codeMatch![1];

  const bundleMoveSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Move…' }) }).nth(1);
  await expect(bundleMoveSelect).toBeVisible();

  await page.locator('input[placeholder="Add a note…"]').fill('E2E: courier confirmed pickup for tomorrow morning.');
  await page.locator('input[placeholder="Add a note…"]').press('Enter').catch(() => {});
  await page.locator('button', { hasText: 'Add' }).last().click();
  await expect(page.getByText('E2E: courier confirmed pickup for tomorrow morning.')).toBeVisible();

  page.once('dialog', (dialog) => void dialog.accept(parcelCode));
  await bundleMoveSelect.selectOption('Received');
  await expect(page.getByText('Parcel moved to Received.')).toBeVisible();
  await expect(page.getByText('✓ code-verified')).toBeVisible();

  await moveSelect.selectOption('Received');
  await expect(page.getByText('Replacement moved to Received.')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept('E2E: customer confirmed replacement received in working condition.'));
  await moveSelect.selectOption('Closed');
  await expect(page.getByText('Closed', { exact: true }).first()).toBeVisible();

  const historySection = page.locator('div', { has: page.getByRole('heading', { name: 'History' }) }).last();
  await expect(historySection.getByText('Requested', { exact: true }).first()).toBeVisible();
  await expect(historySection.getByText(/→ Closed$/)).toBeVisible();
});

test('Replacement journey: rejection path -- a rejected case is auditable and lands in the Closed filter', async ({ page }) => {
  const stamp = Date.now();
  const customerName = `E2E Reject Customer ${stamp}`;

  await loginAs(page, ALPHA_ONLY);
  await gotoReplacementModule(page, ALPHA_ONLY.firmAccess[0]);

  await page.getByRole('button', { name: '+ Direct request' }).click();
  await page.locator('label', { hasText: 'Customer name *' }).locator('input').fill(customerName);
  await page.locator('label', { hasText: 'Avatar product *' }).locator('input').fill(`E2E Reject Product ${stamp}`);
  await page.locator('label', { hasText: 'Reason *' }).locator('input').fill('E2E: retailer requests replacement without evidence.');
  await page.getByRole('button', { name: 'Create replacement case' }).click();

  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill(customerName);
  await page.getByRole('row', { name: new RegExp(customerName) }).click();

  const moveSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Move…' }) }).first();
  await moveSelect.selectOption('Under review');
  await expect(page.getByText('Replacement moved to Under review.')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept('E2E: no purchase evidence provided, cannot approve.'));
  await moveSelect.selectOption('Rejected');
  await expect(page.getByText('Replacement moved to Rejected.')).toBeVisible();

  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill('');
  await page.getByRole('button', { name: 'Open' }).click();
  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill(customerName);
  await expect(page.getByText('No replacement cases match this view.')).toBeVisible();
  await page.getByRole('button', { name: 'Closed' }).click();
  await expect(page.getByRole('row', { name: new RegExp(customerName) })).toBeVisible();
});

test('Replacement journey: receipt with the WRONG code is rejected, parcel stays unverified', async ({ page }) => {
  const stamp = Date.now();
  const customerName = `E2E WrongCode Customer ${stamp}`;

  await loginAs(page, ALPHA_ONLY);
  await gotoReplacementModule(page, ALPHA_ONLY.firmAccess[0]);

  await page.getByRole('button', { name: '+ Direct request' }).click();
  await page.locator('label', { hasText: 'Customer name *' }).locator('input').fill(customerName);
  await page.locator('label', { hasText: 'Avatar product *' }).locator('input').fill(`E2E WrongCode Product ${stamp}`);
  await page.locator('label', { hasText: 'Reason *' }).locator('input').fill('E2E: wrong-code rejection coverage.');
  await page.getByRole('button', { name: 'Create replacement case' }).click();
  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill(customerName);
  await page.getByRole('row', { name: new RegExp(customerName) }).click();

  await page.getByRole('button', { name: '+ New parcel' }).click();
  await page.locator('label', { hasText: 'Pickup / holding location *' }).locator('input').fill('E2E Wrong-Code Pickup');
  await page.getByRole('button', { name: 'Create parcel' }).click();
  await expect(page.getByText(/Parcel created — code /)).toBeVisible();

  const bundleMoveSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Move…' }) }).nth(1);
  page.once('dialog', (dialog) => void dialog.accept('THIS-IS-DEFINITELY-WRONG'));
  await bundleMoveSelect.selectOption('Received');
  await expect(page.locator('.text-red-700')).toBeVisible();
  await expect(page.getByText('✓ code-verified')).toHaveCount(0);
});
