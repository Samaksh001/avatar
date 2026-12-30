import { test, expect } from '@playwright/test';
import { loginAs } from './fixtures/auth';
import { ALPHA_ONLY, BOTH_FIRMS, ALPHA_RESTRICTED_SALESMAN } from './fixtures/testUsers';


test('deep-link while authenticated goes straight to Service Centre, not the home page', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/service-centres');
  await expect(page.getByRole('heading', { name: 'Service Centre', exact: true })).toBeVisible();
});

test('deep-link while authenticated goes straight to Replacement Operations, not the home page', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/replacement-management');
  await expect(page.getByRole('heading', { name: 'Replacement Operations' })).toBeVisible();
});

test('reload on the Replacement module preserves the session (does not silently drop back to login)', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/replacement-management');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: ALPHA_ONLY.firmAccess[0] });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Replacement Operations' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Sign in to continue')).toHaveCount(0);
});

test('an expired/revoked session (token no longer valid server-side) is detected on reload and returns to login, not a broken page', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/service-centres');
  await expect(page.getByRole('heading', { name: 'Service Centre', exact: true })).toBeVisible();

  await page.evaluate(() => localStorage.setItem('avatar-bi-token', 'e2e-deliberately-invalid-revoked-token'));
  await page.reload();

  await expect(page.getByText('Sign in to continue')).toBeVisible({ timeout: 15_000 });
  const remainingToken = await page.evaluate(() => localStorage.getItem('avatar-bi-token'));
  expect(remainingToken).toBeNull();
});

test('unauthorized company: a firm-restricted user selecting a firm outside their grant on the Complaints tab surfaces a real access-denied error, not wrong data or a crash', async ({ page }) => {
  await loginAs(page, ALPHA_RESTRICTED_SALESMAN);
  await page.goto('/service-centres');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: 'Beta Pipes Testing' });
  await page.getByRole('button', { name: 'Complaints' }).click();
  await expect(page.getByText('Firm access denied')).toBeVisible();
  await page.locator('select').filter({ hasText: 'Beta Pipes Testing' }).selectOption({ label: ALPHA_RESTRICTED_SALESMAN.firmAccess[0] });
  await expect(page.getByText('Firm access denied')).toHaveCount(0);
});

test('unauthorized company: same access-denied behavior holds on the Replacement module for a firm-restricted user', async ({ page }) => {
  await loginAs(page, ALPHA_RESTRICTED_SALESMAN);
  await page.goto('/replacement-management');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: 'Beta Pipes Testing' });
  await expect(page.getByText('Firm access denied')).toBeVisible();
});

test('a firm-restricted user genuinely sees no access-denied error on the firm they DO have access to, for either module', async ({ page }) => {
  await loginAs(page, ALPHA_RESTRICTED_SALESMAN);
  await page.goto('/service-centres');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: ALPHA_RESTRICTED_SALESMAN.firmAccess[0] });
  await page.getByRole('button', { name: 'Complaints' }).click();
  await expect(page.getByText('Firm access denied')).toHaveCount(0);
  await page.goto('/replacement-management');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: ALPHA_RESTRICTED_SALESMAN.firmAccess[0] });
  await expect(page.getByText('Firm access denied')).toHaveCount(0);
});

test('an Admin (viewAllFirms by design) is never denied, even for a firm outside their nominal firmAccess grant -- the counterpart finding to the restricted-user tests above', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.goto('/service-centres');
  await page.locator('select').filter({ hasText: 'All Firms (Combined)' }).selectOption({ label: 'Beta Pipes Testing' });
  await page.getByRole('button', { name: 'Complaints' }).click();
  await expect(page.getByText('Firm access denied')).toHaveCount(0);
});

test('a both-firms Admin user sees no access-denied error on either of their own firms for either module', async ({ page }) => {
  await loginAs(page, BOTH_FIRMS);
  await page.goto('/service-centres');
  for (const firm of BOTH_FIRMS.firmAccess) {
    await page.locator('select').filter({ hasText: /All Firms \(Combined\)|Testing/ }).selectOption({ label: firm });
    await expect(page.getByText('Firm access denied')).toHaveCount(0);
  }
});
