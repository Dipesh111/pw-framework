import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import {
  CARDS, EVENTS, FORMATS, HEADERS, ORDER, REASONS, SERVICES, SKUS, TOPICS, last4, orderPayload,
} from '../../src/utils/testData';

// Reads the real Kafka topics (needs KAFKA_BROKERS reachable from the test runner).
test.describe('Kafka event contracts', () => {
  test.skip(!env.kafka.enabled, 'KAFKA_BROKERS not configured - skipping direct Kafka checks');

  test('TC-KAFKA-01 order lifecycle publishes the expected events with a consistent envelope @smoke', async ({ shop, kafka }) => {
    const quantity = ORDER.quantity.multiple;
    const order = await shop.createOrder(orderPayload({ sku: SKUS.laptop, quantity }));

    const created = await kafka.waitForEvent(order.id, EVENTS.orderCreated);
    const reserved = await kafka.waitForEvent(order.id, EVENTS.stockReserved);
    const paid = await kafka.waitForEvent(order.id, EVENTS.paymentProcessed);
    const confirmed = await kafka.waitForEvent(order.id, EVENTS.orderConfirmed);
    const sent = await kafka.waitForEvent(order.id, EVENTS.notificationSent);

    // topics follow the bounded context
    expect([created.topic, reserved.topic, paid.topic, confirmed.topic, sent.topic]).toEqual([
      TOPICS.orders, TOPICS.inventory, TOPICS.payments, TOPICS.orders, TOPICS.notifications,
    ]);

    // payload contract
    expect(created.event.data).toMatchObject({ sku: SKUS.laptop, quantity, cardLast4: last4(CARDS.ok), username: env.users.standard.username });
    expect(created.event.data.totalCents).toBe(order.totalCents);
    expect(paid.event.data).toMatchObject({ transactionId: expect.stringMatching(FORMATS.transactionId), amountCents: order.totalCents });

    // envelope + headers: same correlation id across every hop
    for (const e of [created, reserved, paid, confirmed, sent]) {
      expect(e.event.correlationId).toBe(order.correlationId);
      expect(e.headers[HEADERS.correlationId]).toBe(order.correlationId);
      expect(e.headers[HEADERS.eventType]).toBe(e.event.type);
      expect(e.event.eventId).toEqual(expect.any(String));
    }
    expect(created.headers[HEADERS.sourceService]).toBe(SERVICES.order);
    expect(paid.headers[HEADERS.sourceService]).toBe(SERVICES.payment);

    // causal ordering
    const ts = [created, reserved, paid, confirmed, sent].map((e) => Date.parse(e.event.occurredAt));
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
  });

  test('TC-KAFKA-02 declined payment publishes PaymentFailed, StockReleased and OrderCancelled', async ({ shop, kafka }) => {
    const order = await shop.createOrder(orderPayload({ cardNumber: CARDS.declined }));

    const failed = await kafka.waitForEvent(order.id, EVENTS.paymentFailed);
    expect(failed.event.data.reason).toBe(REASONS.cardDeclined);
    const released = await kafka.waitForEvent(order.id, EVENTS.stockReleased);
    expect(released.event.data).toMatchObject({ sku: SKUS.mouse, quantity: ORDER.quantity.default, reason: REASONS.paymentFailed });
    const cancelled = await kafka.waitForEvent(order.id, EVENTS.orderCancelled);
    expect(cancelled.event.data.reason).toBe(REASONS.cardDeclined);

    const types = kafka.eventsFor(order.id).map((e) => e.event.type);
    expect(types).not.toContain(EVENTS.paymentProcessed);
    expect(types).not.toContain(EVENTS.orderConfirmed);
  });

  test('TC-KAFKA-03 out of stock publishes StockRejected and no payment events', async ({ shop, kafka }) => {
    const order = await shop.createOrder(orderPayload({ sku: SKUS.outOfStock }));
    const rejected = await kafka.waitForEvent(order.id, EVENTS.stockRejected);
    expect(rejected.event.data.reason).toBe(REASONS.outOfStock);
    await kafka.waitForEvent(order.id, EVENTS.orderCancelled);
    expect(kafka.eventsFor(order.id).some((e) => e.topic === TOPICS.payments)).toBe(false);
  });
});
