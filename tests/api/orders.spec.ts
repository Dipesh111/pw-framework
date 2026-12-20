import { randomUUID } from 'crypto';
import { test, expect } from '../../src/fixtures';
import { CARDS, SKUS, orderPayload } from '../../src/utils/testData';

test.describe('Orders API - validation & security', () => {
  test('TC-ORD-01 requires authentication', async ({ api }) => {
    const res = await api.post('/api/orders', { data: orderPayload() });
    expect(res.status()).toBe(401);
  });

  const invalid: Array<[string, Record<string, unknown>, string]> = [
    ['missing sku', { quantity: 1, cardNumber: CARDS.ok }, 'sku is required'],
    ['quantity 0', { sku: SKUS.mouse, quantity: 0, cardNumber: CARDS.ok }, 'quantity must be'],
    ['quantity 11', { sku: SKUS.mouse, quantity: 11, cardNumber: CARDS.ok }, 'quantity must be'],
    ['quantity as string', { sku: SKUS.mouse, quantity: '2', cardNumber: CARDS.ok }, 'quantity must be'],
    ['short card number', { sku: SKUS.mouse, quantity: 1, cardNumber: '1234' }, 'Invalid card number'],
    ['non-numeric card', { sku: SKUS.mouse, quantity: 1, cardNumber: 'abcd-efgh-ijkl-mnop' }, 'Invalid card number'],
  ];
  for (const [name, payload, message] of invalid) {
    test(`TC-ORD-02 rejects ${name} with 400`, async ({ shop }) => {
      const res = await shop.createOrderRaw(payload);
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toContain(message);
    });
  }

  test('TC-ORD-03 unknown product -> 422 (synchronous inventory lookup)', async ({ shop }) => {
    const res = await shop.createOrderRaw(orderPayload({ sku: 'DOES-NOT-EXIST' }));
    expect(res.status()).toBe(422);
  });

  test('TC-ORD-04 unknown order id -> 404', async ({ shop }) => {
    expect((await shop.getOrderRaw(2_000_000_000)).status()).toBe(404);
    expect((await shop.getOrderRaw('abc')).status()).toBe(404);
  });
});

test.describe('Orders API - lifecycle (eventual consistency)', () => {
  test('TC-ORD-05 happy path: PENDING -> CONFIRMED with correct total and notification @smoke', async ({ shop }) => {
    const [mouse] = (await shop.products()).filter((p) => p.sku === SKUS.mouse);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.mouse, quantity: 3 }));

    expect(created).toMatchObject({ status: 'PENDING', quantity: 3, correlationId: expect.any(String) });
    expect(created.totalCents).toBe(mouse.priceCents * 3);

    const confirmed = await shop.waitForStatus(created.id, 'CONFIRMED');
    expect(confirmed.cancelReason).toBeNull();
    await shop.waitForNotification(created.id, 'ORDER_CONFIRMED');
  });

  test('TC-ORD-06 declined card -> CANCELLED (card_declined) + cancellation notification', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload({ cardNumber: CARDS.declined }));
    const order = await shop.waitForStatus(created.id, 'CANCELLED');
    expect(order.cancelReason).toBe('card_declined');
    await shop.waitForNotification(created.id, 'ORDER_CANCELLED');
  });

  test('TC-ORD-07 insufficient funds -> CANCELLED (insufficient_funds)', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload({ cardNumber: CARDS.insufficientFunds }));
    const order = await shop.waitForStatus(created.id, 'CANCELLED');
    expect(order.cancelReason).toBe('insufficient_funds');
  });

  test('TC-ORD-08 out of stock -> CANCELLED (out_of_stock)', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload({ sku: SKUS.outOfStock }));
    const order = await shop.waitForStatus(created.id, 'CANCELLED');
    expect(order.cancelReason).toBe('out_of_stock');
  });

  test('TC-ORD-09 created order is listed for the user', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload());
    const orders = await shop.listOrders();
    expect(orders.map((o) => o.id)).toContain(created.id);
  });

  test('TC-ORD-10 client supplied x-correlation-id is propagated end to end', async ({ shop }) => {
    const correlationId = `pw-${randomUUID()}`;
    const created = await shop.createOrder(orderPayload(), { 'x-correlation-id': correlationId });
    expect(created.correlationId).toBe(correlationId);
  });
});
