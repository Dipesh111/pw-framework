import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { SKUS } from '../../src/utils/testData';

// Session comes from the `setup` project (storageState).
test.describe('Placing orders in the UI (async saga across services)', () => {
  test.beforeEach(async ({ shopPage }) => {
    await shopPage.open();
  });

  test('TC-UIORD-01 order is confirmed after stock + payment succeed @smoke', async ({ shopPage }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.laptop });
    await expect(shopPage.status(id)).toHaveText(/PENDING|CONFIRMED/); // may already be settled on a fast stack
    await expect(shopPage.status(id)).toHaveText('CONFIRMED', { timeout: env.flowTimeoutMs });
  });

  test('TC-UIORD-02 declined card cancels the order', async ({ shopPage }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse, card: '4000 0000 0000 0002' });
    await expect(shopPage.status(id)).toHaveText('CANCELLED', { timeout: env.flowTimeoutMs });
    await expect(shopPage.reason(id)).toHaveText('card_declined');
  });

  test('TC-UIORD-03 out-of-stock product cancels the order', async ({ shopPage }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.outOfStock });
    await expect(shopPage.status(id)).toHaveText('CANCELLED', { timeout: env.flowTimeoutMs });
    await expect(shopPage.reason(id)).toHaveText('out_of_stock');
  });

  test('TC-UIORD-04 invalid quantity is rejected by the API and shown in the UI', async ({ shopPage }) => {
    await shopPage.placeOrder({ sku: SKUS.mouse, quantity: 0 });
    await expect(shopPage.orderError).toContainText('quantity must be');
  });

  test('TC-UIORD-05 invalid card number is rejected', async ({ shopPage }) => {
    await shopPage.placeOrder({ sku: SKUS.mouse, card: '1234' });
    await expect(shopPage.orderError).toHaveText('Invalid card number');
  });

  test('TC-UIORD-06 trace panel shows the request travelling through every service', async ({ shopPage, shop, traces }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse });
    await expect(shopPage.status(id)).toHaveText('CONFIRMED', { timeout: env.flowTimeoutMs });

    // wait until the last hop (notification) has been collected, then open the panel
    const order = await shop.getOrder(id);
    await traces.waitForSequence(order.correlationId, [
      { service: 'notification-service', kind: 'produce', name: 'notifications.events:NotificationSent' },
    ]);

    await shopPage.openTrace(id);
    for (const service of ['gateway', 'order-service', 'inventory-service', 'payment-service', 'notification-service']) {
      await expect(shopPage.traceSpans(id).filter({ hasText: service }).first()).toBeVisible();
    }
  });
});
