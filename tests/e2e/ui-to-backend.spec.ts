import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { FLOWS } from '../../src/utils/spans';
import { SKUS } from '../../src/utils/testData';

// Act in the browser, then verify the whole backend choreography without touching the UI.
test.describe('UI action -> downstream effects', () => {
  test.beforeEach(async ({ shopPage }) => {
    await shopPage.open();
  });

  test('TC-E2E-01 order placed in the UI flows through every microservice @smoke', async ({ shopPage, shop, traces }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse, quantity: 2 });
    await expect(shopPage.status(id)).toHaveText('CONFIRMED', { timeout: env.flowTimeoutMs });

    const order = await shop.getOrder(id); // API view agrees with the UI
    expect(order.status).toBe('CONFIRMED');
    await traces.waitForSequence(order.correlationId, FLOWS.happyPath);
    await shop.waitForNotification(id, 'ORDER_CONFIRMED');
  });

  test('TC-E2E-02 declined card in the UI is reflected in payments + inventory data', async ({ shopPage, shopDb }) => {
    test.skip(!env.db.enabled, 'DB_URL not configured');
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse, card: '4000 0000 0000 0002' });
    await expect(shopPage.status(id)).toHaveText('CANCELLED', { timeout: env.flowTimeoutMs });

    expect(await shopDb.payment(id)).toMatchObject({ status: 'FAILED', failure_reason: 'card_declined' });
    await expect.poll(async () => (await shopDb.reservation(id)).status, { timeout: env.flowTimeoutMs }).toBe('RELEASED');
  });
});
