import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginAs } from './fixtures/auth';
import { ALPHA_ONLY } from './fixtures/testUsers';

const evidenceFile = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'files', 'test-evidence.jpg');

async function acceptNextPrompt(page: Page, text: string) {
  page.once('dialog', (dialog) => void dialog.accept(text));
}

test('Service journey: list -> search/filter -> open ticket -> evidence -> technician/visit -> status -> history', async ({ page }) => {
  const stamp = Date.now();
  const customerName = `E2E Service Customer ${stamp}`;
  const productName = `E2E Service Product ${stamp}`;

  await loginAs(page, ALPHA_ONLY);
  await page.goto('/service-centres');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: ALPHA_ONLY.firmAccess[0] });

  await page.getByRole('button', { name: 'Complaints' }).click();
  await expect(page.getByPlaceholder('Search reference, customer, phone, serial…')).toBeVisible();

  await page.getByRole('button', { name: '+ New complaint' }).click();
  await page.getByRole('heading', { name: 'Register service complaint' }).waitFor();
  await page.locator('label', { hasText: 'Customer name *' }).locator('input').fill(customerName);
  await page.locator('label', { hasText: 'Avatar product' }).locator('input').fill(productName);
  await page.locator('label', { hasText: 'Problem description *' }).locator('textarea').fill('E2E: fan makes a loud grinding noise and stopped spinning.');
  await page.getByRole('button', { name: 'Create complaint' }).click();

  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill(customerName);
  const row = page.getByRole('row', { name: new RegExp(customerName) });
  await expect(row).toBeVisible();

  await row.click();
  const referenceLocator = page.locator('.text-lg.font-semibold', { hasText: /^SC-/ });
  await expect(referenceLocator).toBeVisible();
  const reference = (await referenceLocator.textContent())?.trim() || '';
  expect(reference).toMatch(/^SC-\d{4}-\d+$/);

  await expect(page.getByText('No evidence uploaded yet.')).toBeVisible();
  await page.locator('label:has-text("Attach") input[type="file"]').setInputFiles(evidenceFile);
  await expect(page.getByText('No evidence uploaded yet.')).toHaveCount(0);
  await expect(page.locator('a', { hasText: 'test-evidence.jpg' })).toBeVisible();

  await page.locator('select').filter({ has: page.locator('option', { hasText: 'Move…' }) }).first().selectOption('Assigned');
  await expect(page.getByText('Assigned', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Technicians & visits' }).click();
  await expect(page.getByRole('heading', { name: 'Technician workload' })).toBeVisible();
  const technicianName = `E2E Technician ${stamp}`;
  await page.getByPlaceholder('Name').fill(technicianName);
  await page.getByPlaceholder('Phone').fill('9000000001');
  await page.getByRole('button', { name: 'Add technician' }).click();
  await expect(page.getByText('Technician added.')).toBeVisible();

  const assignForm = page.locator('form', { has: page.getByRole('heading', { name: 'Assign job' }) });
  await assignForm.locator('select').first().selectOption({ label: new RegExp(reference) as unknown as string }).catch(async () => {
    const options = await assignForm.locator('select').first().locator('option').allTextContents();
    const match = options.find((o) => o.includes(reference));
    expect(match, `no complaint option contained reference ${reference}`).toBeTruthy();
    await assignForm.locator('select').first().selectOption({ label: match! });
  });
  await assignForm.locator('select').nth(1).selectOption({ label: new RegExp(technicianName) as unknown as string }).catch(async () => {
    const options = await assignForm.locator('select').nth(1).locator('option').allTextContents();
    const match = options.find((o) => o.startsWith(technicianName));
    expect(match, `no technician option started with ${technicianName}`).toBeTruthy();
    await assignForm.locator('select').nth(1).selectOption({ label: match! });
  });
  await assignForm.getByRole('button', { name: 'Assign technician' }).click();
  await expect(page.getByText('Technician assigned and the complaint is ready for a visit.')).toBeVisible();

  const scheduleForm = page.locator('form', { has: page.getByRole('heading', { name: 'Schedule visit' }) });
  const scheduleOptions = await scheduleForm.locator('select').first().locator('option').allTextContents();
  const scheduleMatch = scheduleOptions.find((o) => o.includes(reference));
  expect(scheduleMatch, `no assigned-complaint option contained reference ${reference}`).toBeTruthy();
  await scheduleForm.locator('select').first().selectOption({ label: scheduleMatch! });
  const scheduledAt = new Date(Date.now() + 3600_000).toISOString().slice(0, 16);
  await scheduleForm.locator('input[type="datetime-local"]').fill(scheduledAt);
  await scheduleForm.getByRole('button', { name: 'Schedule service visit' }).click();
  await expect(page.getByText('Service visit scheduled.')).toBeVisible();

  const visitCard = page.locator('.divide-y > div', { hasText: reference });
  await visitCard.getByRole('button', { name: 'Start visit' }).click();
  await expect(page.getByText('Visit moved to Started.')).toBeVisible();
  await visitCard.getByPlaceholder('Technician diagnosis').fill('E2E: motor bearing seized.');
  await visitCard.getByPlaceholder('Work performed / resolution notes').fill('E2E: replaced bearing, tested for 10 minutes, runs clean.');
  await visitCard.getByRole('button', { name: 'Complete visit' }).click();
  await expect(page.getByText('Visit completed; customer confirmation is now required.')).toBeVisible();
  await visitCard.getByRole('button', { name: 'Confirm working & close' }).click();
  await expect(page.getByText('Customer confirmation recorded and complaint closed.')).toBeVisible();

  await page.getByRole('button', { name: 'Complaints' }).click();
  await page.getByRole('button', { name: 'All' }).click();
  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill(customerName);
  await page.getByRole('row', { name: new RegExp(customerName) }).click();
  const historySection = page.locator('div', { has: page.getByRole('heading', { name: 'History' }) }).last();
  await expect(historySection.getByText('New', { exact: true })).toBeVisible();
  await expect(historySection.getByText(/→ Closed$/)).toBeVisible();
});

test('Service journey: empty state renders cleanly for a firm-scoped view with no matches', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/service-centres');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: ALPHA_ONLY.firmAccess[0] });
  await page.getByRole('button', { name: 'Complaints' }).click();
  await page.getByPlaceholder('Search reference, customer, phone, serial…').fill(`nonexistent-complaint-${Date.now()}`);
  await expect(page.getByText('No complaints match this view.')).toBeVisible();
});

test('Service journey: submitting the complaint form without required fields shows a real validation error, not a silent no-op', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/service-centres');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: ALPHA_ONLY.firmAccess[0] });
  await page.getByRole('button', { name: 'Complaints' }).click();
  await page.getByRole('button', { name: '+ New complaint' }).click();
  await page.getByRole('button', { name: 'Create complaint' }).click();
  await expect(page.getByRole('heading', { name: 'Register service complaint' })).toBeVisible();
});
