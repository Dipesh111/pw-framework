import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { FLOWS } from '../../src/utils/spans';
import {
  CARDS, NOTIFICATION, ORDER, ORDER_STATUS, PAYMENT_STATUS, REASONS, RESERVATION_STATUS, SKUS, uiCard,
} from '../../src/utils/testData';

// Act in the browser, then verify the whole backend choreography without touching the UI.
test.describe('UI action -> downstream effects', () => {
  test.beforeEach(async ({ shopPage }) => {
    await shopPage.open();
  });

  test('TC-E2E-01 order placed in the UI flows through every microservice @smoke', async ({ shopPage, shop, traces }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse, quantity: ORDER.quantity.multiple });
    await expect(shopPage.status(id)).toHaveText(ORDER_STATUS.confirmed, { timeout: env.flowTimeoutMs });

    const order = await shop.getOrder(id); // API view agrees with the UI
    expect(order.status).toBe(ORDER_STATUS.confirmed);
    await traces.waitForSequence(order.correlationId, FLOWS.happyPath);
    await shop.waitForNotification(id, NOTIFICATION.types.orderConfirmed);
  });

  test('TC-E2E-02 declined card in the UI is reflected in payments + inventory data', async ({ shopPage, shopDb }) => {
    test.skip(!env.db.enabled, 'DB_URL not configured');
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse, card: uiCard(CARDS.declined) });
    await expect(shopPage.status(id)).toHaveText(ORDER_STATUS.cancelled, { timeout: env.flowTimeoutMs });

    expect(await shopDb.payment(id)).toMatchObject({ status: PAYMENT_STATUS.failed, failure_reason: REASONS.cardDeclined });
    await expect.poll(async () => (await shopDb.reservation(id)).status, { timeout: env.flowTimeoutMs }).toBe(RESERVATION_STATUS.released);
  });
});
