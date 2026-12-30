import { test, expect } from '@playwright/test';
import { loginAs } from './fixtures/auth';
import { ALPHA_ONLY } from './fixtures/testUsers';

test('Service Centres: Technicians & visits tab is reachable and adding a technician works', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/service-centres');

  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: ALPHA_ONLY.firmAccess[0] });

  await page.getByRole('button', { name: 'Technicians & visits' }).click();
  await expect(page.getByRole('heading', { name: 'Technician workload' })).toBeVisible();

  const technicianName = `E2E Technician ${Date.now()}`;
  await page.getByPlaceholder('Name').fill(technicianName);
  await page.getByPlaceholder('Phone').fill('9000000000');
  await page.getByRole('button', { name: 'Add technician' }).click();

  await expect(page.getByText('Technician added.')).toBeVisible();
  await expect(page.getByRole('cell', { name: technicianName })).toBeVisible();
});
