import { test, expect } from '@playwright/test';
import { loginAs, logout } from './fixtures/auth';
import { ALPHA_ONLY, BETA_ONLY, BOTH_FIRMS } from './fixtures/testUsers';

for (const user of [ALPHA_ONLY, BETA_ONLY, BOTH_FIRMS]) {
  test(`${user.name}: login -> firm scoping -> key module -> logout`, async ({ page }) => {
    await loginAs(page, user);

    const firmSelect = page.locator('select').filter({ hasText: 'All Firms (Combined)' });
    await expect(firmSelect).toBeVisible();
    const optionLabels = await firmSelect.locator('option').allTextContents();
    expect(optionLabels).toContain('All Firms (Combined)');
    for (const firm of user.firmAccess) expect(optionLabels).toContain(firm);
    await expect(firmSelect).toHaveValue('__combined__');

    await page.getByTitle('Settings').click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    await logout(page, user);
    await page.goBack();
    await expect(page.getByText('Sign in to continue')).toBeVisible();
  });
}

test('direct deep-link while unauthenticated redirects to login, not a blank/broken page', async ({ page }) => {
  await page.goto('/sales');
  await expect(page.getByText('Sign in to continue')).toBeVisible();
});

test('refresh after login preserves the session (token survives a hard reload)', async ({ page }) => {
  await loginAs(page, ALPHA_ONLY);
  await page.reload();
  await expect(page.getByText(`${ALPHA_ONLY.name} · ${ALPHA_ONLY.role}`)).toBeVisible({ timeout: 15_000 });
});

test('deep-link while authenticated goes straight to the requested module, not the home page', async ({ page }) => {
  await loginAs(page, BOTH_FIRMS);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});
