import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { FLOWS } from '../../src/utils/spans';
import {
  CARDS, ERRORS, INVALID_CARDS, ORDER, ORDER_STATUS, REASONS, SERVICES, SKUS, uiCard,
} from '../../src/utils/testData';

// Session comes from the `setup` project (storageState).
test.describe('Placing orders in the UI (async saga across services)', () => {
  test.beforeEach(async ({ shopPage }) => {
    await shopPage.open();
  });

  test('TC-UIORD-01 order is confirmed after stock + payment succeed @smoke', async ({ shopPage }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.laptop });
    await expect(shopPage.status(id)).toHaveText(new RegExp(`${ORDER_STATUS.pending}|${ORDER_STATUS.confirmed}`)); // may already be settled on a fast stack
    await expect(shopPage.status(id)).toHaveText(ORDER_STATUS.confirmed, { timeout: env.flowTimeoutMs });
  });

  test('TC-UIORD-02 declined card cancels the order', async ({ shopPage }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse, card: uiCard(CARDS.declined) });
    await expect(shopPage.status(id)).toHaveText(ORDER_STATUS.cancelled, { timeout: env.flowTimeoutMs });
    await expect(shopPage.reason(id)).toHaveText(REASONS.cardDeclined);
  });

  test('TC-UIORD-03 out-of-stock product cancels the order', async ({ shopPage }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.outOfStock });
    await expect(shopPage.status(id)).toHaveText(ORDER_STATUS.cancelled, { timeout: env.flowTimeoutMs });
    await expect(shopPage.reason(id)).toHaveText(REASONS.outOfStock);
  });

  test('TC-UIORD-04 invalid quantity is rejected by the API and shown in the UI', async ({ shopPage }) => {
    await shopPage.placeOrder({ sku: SKUS.mouse, quantity: ORDER.quantity.min - 1 });
    await expect(shopPage.orderError).toContainText(ERRORS.quantityRange);
  });

  test('TC-UIORD-05 invalid card number is rejected', async ({ shopPage }) => {
    await shopPage.placeOrder({ sku: SKUS.mouse, card: INVALID_CARDS.tooShort });
    await expect(shopPage.orderError).toHaveText(ERRORS.invalidCard);
  });

  test('TC-UIORD-06 trace panel shows the request travelling through every service', async ({ shopPage, shop, traces }) => {
    const id = await shopPage.placeOrderAndGetId({ sku: SKUS.mouse });
    await expect(shopPage.status(id)).toHaveText(ORDER_STATUS.confirmed, { timeout: env.flowTimeoutMs });

    // wait until the last hop (notification) has been collected, then open the panel
    const order = await shop.getOrder(id);
    await traces.waitForSequence(order.correlationId, FLOWS.happyPath.slice(-1));

    await shopPage.openTrace(id);
    for (const service of Object.values(SERVICES)) {
      await expect(shopPage.traceSpans(id).filter({ hasText: service }).first()).toBeVisible();
    }
  });
});
