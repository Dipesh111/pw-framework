import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { CARDS, SKUS, orderPayload } from '../../src/utils/testData';

// Reads the real Kafka topics (needs KAFKA_BROKERS reachable from the test runner).
test.describe('Kafka event contracts', () => {
  test.skip(!env.kafka.enabled, 'KAFKA_BROKERS not configured - skipping direct Kafka checks');

  test('TC-KAFKA-01 order lifecycle publishes the expected events with a consistent envelope @smoke', async ({ shop, kafka }) => {
    const order = await shop.createOrder(orderPayload({ sku: SKUS.laptop, quantity: 2 }));

    const created = await kafka.waitForEvent(order.id, 'OrderCreated');
    const reserved = await kafka.waitForEvent(order.id, 'StockReserved');
    const paid = await kafka.waitForEvent(order.id, 'PaymentProcessed');
    const confirmed = await kafka.waitForEvent(order.id, 'OrderConfirmed');
    const sent = await kafka.waitForEvent(order.id, 'NotificationSent');

    // topics follow the bounded context
    expect([created.topic, reserved.topic, paid.topic, confirmed.topic, sent.topic]).toEqual([
      'orders.events', 'inventory.events', 'payments.events', 'orders.events', 'notifications.events',
    ]);

    // payload contract
    expect(created.event.data).toMatchObject({ sku: SKUS.laptop, quantity: 2, cardLast4: '4242', username: env.users.standard.username });
    expect(created.event.data.totalCents).toBe(order.totalCents);
    expect(paid.event.data).toMatchObject({ transactionId: expect.stringMatching(/^txn_/), amountCents: order.totalCents });

    // envelope + headers: same correlation id across every hop
    for (const e of [created, reserved, paid, confirmed, sent]) {
      expect(e.event.correlationId).toBe(order.correlationId);
      expect(e.headers['x-correlation-id']).toBe(order.correlationId);
      expect(e.headers['x-event-type']).toBe(e.event.type);
      expect(e.event.eventId).toEqual(expect.any(String));
    }
    expect(created.headers['x-source-service']).toBe('order-service');
    expect(paid.headers['x-source-service']).toBe('payment-service');

    // causal ordering
    const ts = [created, reserved, paid, confirmed, sent].map((e) => Date.parse(e.event.occurredAt));
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
  });

  test('TC-KAFKA-02 declined payment publishes PaymentFailed, StockReleased and OrderCancelled', async ({ shop, kafka }) => {
    const order = await shop.createOrder(orderPayload({ cardNumber: CARDS.declined }));

    const failed = await kafka.waitForEvent(order.id, 'PaymentFailed');
    expect(failed.event.data.reason).toBe('card_declined');
    const released = await kafka.waitForEvent(order.id, 'StockReleased');
    expect(released.event.data).toMatchObject({ sku: SKUS.mouse, quantity: 1, reason: 'payment_failed' });
    const cancelled = await kafka.waitForEvent(order.id, 'OrderCancelled');
    expect(cancelled.event.data.reason).toBe('card_declined');

    const types = kafka.eventsFor(order.id).map((e) => e.event.type);
    expect(types).not.toContain('PaymentProcessed');
    expect(types).not.toContain('OrderConfirmed');
  });

  test('TC-KAFKA-03 out of stock publishes StockRejected and no payment events', async ({ shop, kafka }) => {
    const order = await shop.createOrder(orderPayload({ sku: SKUS.outOfStock }));
    const rejected = await kafka.waitForEvent(order.id, 'StockRejected');
    expect(rejected.event.data.reason).toBe('out_of_stock');
    await kafka.waitForEvent(order.id, 'OrderCancelled');
    expect(kafka.eventsFor(order.id).some((e) => e.topic === 'payments.events')).toBe(false);
  });
});
