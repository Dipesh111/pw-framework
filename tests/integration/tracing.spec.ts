import { randomUUID } from 'crypto';
import { test, expect } from '../../src/fixtures';
import { CARDS, SKUS, orderPayload } from '../../src/utils/testData';
import { FLOWS } from '../../src/utils/spans';

// Asserts the *internal* choreography between microservices using the trace collector.
test.describe('Distributed tracing across microservices', () => {
  test('TC-TRACE-01 happy path touches all services in the expected order @smoke', async ({ shop, traces }) => {
    const order = await shop.createOrder(orderPayload({ sku: SKUS.mouse }));
    const trace = await traces.waitForSequence(order.correlationId, FLOWS.happyPath);

    expect(trace.services).toEqual(
      expect.arrayContaining(['gateway', 'order-service', 'inventory-service', 'payment-service', 'notification-service']),
    );
    expect(trace.status).toBe('ok');
    expect(trace.spans.every((s) => s.status === 'ok')).toBe(true);
  });

  test('TC-TRACE-02 declined payment triggers compensation (stock released) and cancellation', async ({ shop, traces }) => {
    const order = await shop.createOrder(orderPayload({ cardNumber: CARDS.declined }));
    await traces.waitForSequence(order.correlationId, FLOWS.paymentDeclined);
    await traces.waitForSequence(order.correlationId, FLOWS.paymentDeclinedCompensation);
  });

  test('TC-TRACE-03 out of stock never reaches payment-service', async ({ shop, traces }) => {
    const order = await shop.createOrder(orderPayload({ sku: SKUS.outOfStock }));
    const trace = await traces.waitForSequence(order.correlationId, FLOWS.outOfStock);
    expect(trace.services).not.toContain('payment-service');
  });

  test('TC-TRACE-04 caller supplied correlation id becomes the trace id', async ({ shop, traces }) => {
    const correlationId = `pw-trace-${randomUUID()}`;
    await shop.createOrder(orderPayload(), { 'x-correlation-id': correlationId });
    const trace = await traces.waitForSequence(correlationId, FLOWS.happyPath);
    expect(trace.correlationId).toBe(correlationId);
    expect(trace.spanCount).toBeGreaterThanOrEqual(FLOWS.happyPath.length);
  });

  test('TC-TRACE-05 unknown correlation id yields an empty trace', async ({ traces }) => {
    const trace = await traces.get(`missing-${randomUUID()}`);
    expect(trace.spanCount).toBe(0);
  });
});
