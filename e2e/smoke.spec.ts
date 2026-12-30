import { test, expect } from '@playwright/test';

test('login page renders with real content, no data touched', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Avatar BI' })).toBeVisible();
  await expect(page.getByText('Sign in to continue')).toBeVisible();

  const usernameInput = page.getByText('Username').locator('xpath=following-sibling::input[1]');
  const passwordInput = page.locator('input[type="password"]');
  await expect(usernameInput).toBeVisible();
  await expect(passwordInput).toBeVisible();

  const submitButton = page.getByRole('button', { name: /sign in/i });
  await expect(submitButton).toBeVisible();
  await expect(submitButton).toBeDisabled();
});
