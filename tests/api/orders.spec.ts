import { test, expect } from '../../src/fixtures';
import {
  CARDS, ERRORS, HEADERS, INVALID_CARDS, NOTIFICATION, ORDER, ORDER_STATUS, REASONS, SKUS, UNKNOWN,
  newCorrelationId, orderPayload,
} from '../../src/utils/testData';

test.describe('Orders API - validation & security', () => {
  test('TC-ORD-01 requires authentication', async ({ api }) => {
    const res = await api.post('/api/orders', { data: orderPayload() });
    expect(res.status()).toBe(401);
  });

  const { min, max } = ORDER.quantity;
  const invalid: Array<[string, Record<string, unknown>, string]> = [
    ['missing sku', { quantity: min, cardNumber: CARDS.ok }, ERRORS.skuRequired],
    [`quantity ${min - 1}`, orderPayload({ quantity: min - 1 }), ERRORS.quantityRange],
    [`quantity ${max + 1}`, orderPayload({ quantity: max + 1 }), ERRORS.quantityRange],
    ['quantity as string', { ...orderPayload(), quantity: String(ORDER.quantity.multiple) }, ERRORS.quantityRange],
    ['short card number', orderPayload({ cardNumber: INVALID_CARDS.tooShort }), ERRORS.invalidCard],
    ['non-numeric card', orderPayload({ cardNumber: INVALID_CARDS.nonNumeric }), ERRORS.invalidCard],
  ];
  for (const [name, payload, message] of invalid) {
    test(`TC-ORD-02 rejects ${name} with 400`, async ({ shop }) => {
      const res = await shop.createOrderRaw(payload);
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toContain(message);
    });
  }

  test('TC-ORD-03 unknown product -> 422 (synchronous inventory lookup)', async ({ shop }) => {
    const res = await shop.createOrderRaw(orderPayload({ sku: UNKNOWN.sku }));
    expect(res.status()).toBe(422);
  });

  test('TC-ORD-04 unknown order id -> 404', async ({ shop }) => {
    expect((await shop.getOrderRaw(UNKNOWN.orderIds.numeric)).status()).toBe(404);
    expect((await shop.getOrderRaw(UNKNOWN.orderIds.nonNumeric)).status()).toBe(404);
  });
});

test.describe('Orders API - lifecycle (eventual consistency)', () => {
  test('TC-ORD-05 happy path: PENDING -> CONFIRMED with correct total and notification @smoke', async ({ shop }) => {
    const quantity = ORDER.quantity.bulk;
    const [mouse] = (await shop.products()).filter((p) => p.sku === SKUS.mouse);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.mouse, quantity }));

    expect(created).toMatchObject({ status: ORDER_STATUS.pending, quantity, correlationId: expect.any(String) });
    expect(created.totalCents).toBe(mouse.priceCents * quantity);

    const confirmed = await shop.waitForStatus(created.id, ORDER_STATUS.confirmed);
    expect(confirmed.cancelReason).toBeNull();
    await shop.waitForNotification(created.id, NOTIFICATION.types.orderConfirmed);
  });

  test('TC-ORD-06 declined card -> CANCELLED (card_declined) + cancellation notification', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload({ cardNumber: CARDS.declined }));
    const order = await shop.waitForStatus(created.id, ORDER_STATUS.cancelled);
    expect(order.cancelReason).toBe(REASONS.cardDeclined);
    await shop.waitForNotification(created.id, NOTIFICATION.types.orderCancelled);
  });

  test('TC-ORD-07 insufficient funds -> CANCELLED (insufficient_funds)', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload({ cardNumber: CARDS.insufficientFunds }));
    const order = await shop.waitForStatus(created.id, ORDER_STATUS.cancelled);
    expect(order.cancelReason).toBe(REASONS.insufficientFunds);
  });

  test('TC-ORD-08 out of stock -> CANCELLED (out_of_stock)', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload({ sku: SKUS.outOfStock }));
    const order = await shop.waitForStatus(created.id, ORDER_STATUS.cancelled);
    expect(order.cancelReason).toBe(REASONS.outOfStock);
  });

  test('TC-ORD-09 created order is listed for the user', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload());
    const orders = await shop.listOrders();
    expect(orders.map((o) => o.id)).toContain(created.id);
  });

  test('TC-ORD-10 client supplied x-correlation-id is propagated end to end', async ({ shop }) => {
    const correlationId = newCorrelationId();
    const created = await shop.createOrder(orderPayload(), { [HEADERS.correlationId]: correlationId });
    expect(created.correlationId).toBe(correlationId);
  });
});
