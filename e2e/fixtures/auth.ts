import { expect, type Page } from '@playwright/test';
import type { TestUser } from './testUsers';

export async function loginAs(page: Page, user: TestUser) {
  await page.goto('/');
  const usernameInput = page.getByText('Username').locator('xpath=following-sibling::input[1]');
  const passwordInput = page.locator('input[type="password"]');
  await usernameInput.fill(user.username);
  await passwordInput.fill(user.password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page.getByText(`${user.name} · ${user.role}`)).toBeVisible();
}

export async function logout(page: Page, user: TestUser) {
  await page.getByRole('button', { name: `${user.name} · ${user.role}` }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Avatar BI' })).toBeVisible();
  await expect(page.getByText('Sign in to continue')).toBeVisible();
}
