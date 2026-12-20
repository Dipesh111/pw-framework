import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { AUTH, ERRORS } from '../../src/utils/testData';

test.describe('Login', () => {
  test.use({ storageState: { cookies: [], origins: [] } }); // start logged out

  test('TC-LOGIN-01 valid user lands on the shop @smoke', async ({ page, loginPage, shopPage }) => {
    await loginPage.open();
    await loginPage.login(env.users.standard.username, env.users.standard.password);
    await expect(page).toHaveURL(/\/shop/);
    await expect(shopPage.currentUser).toHaveText(env.users.standard.username);
  });

  test('TC-LOGIN-02 wrong password shows an error', async ({ loginPage }) => {
    await loginPage.open();
    await loginPage.login(env.users.standard.username, AUTH.wrongPassword);
    await expect(loginPage.error).toHaveText(ERRORS.invalidCredentials);
  });

  test('TC-LOGIN-03 locked account is rejected', async ({ loginPage }) => {
    await loginPage.open();
    await loginPage.login(env.users.locked.username, env.users.locked.password);
    await expect(loginPage.error).toContainText(ERRORS.accountLocked);
  });

  test('TC-LOGIN-04 logout returns to the login page', async ({ loginPage, shopPage }) => {
    await loginPage.open();
    await loginPage.login(env.users.standard.username, env.users.standard.password);
    await expect(shopPage.currentUser).not.toBeEmpty();
    await shopPage.logout();
    await expect(loginPage.loginButton).toBeVisible();
  });

  test('TC-LOGIN-05 shop page redirects anonymous visitors to login', async ({ page, loginPage }) => {
    await page.goto('/shop');
    await expect(loginPage.loginButton).toBeVisible();
  });
});
