import { test as setup, expect } from '@playwright/test';
import { LoginPage } from '../src/pages/LoginPage';
import { env } from '../src/config/env';

setup('authenticate standard user via UI', async ({ page }) => {
  const login = new LoginPage(page);
  await login.open();
  await login.login(env.users.standard.username, env.users.standard.password);
  await expect(page).toHaveURL(/\/shop/);
  await page.context().storageState({ path: 'playwright/.auth/user.json' });
});
