import { createHash } from 'crypto';
import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { FLOWS } from '../../src/utils/spans';
import { orderPayload } from '../../src/utils/testData';

const traceIdFor = (correlationId: string) => createHash('sha256').update(correlationId).digest('hex').slice(0, 32);

// Cross-checks our trace collector against an independent OpenTelemetry backend (Jaeger).
test.describe('OpenTelemetry / Jaeger', () => {
  test.skip(!env.jaegerUrl, 'JAEGER_URL not set (start with `npm run stack:up:tracing`)');

  test('TC-OTEL-01 order journey is visible in Jaeger with one span per hop', async ({ shop, traces, request }) => {
    const order = await shop.createOrder(orderPayload());
    const trace = await traces.waitForSequence(order.correlationId, FLOWS.happyPath);
    const traceId = traceIdFor(order.correlationId);
    expect(trace.otelTraceId).toBe(traceId); // contract between collector and test

    await expect
      .poll(
        async () => {
          const res = await request.get(`${env.jaegerUrl}/api/traces/${traceId}`);
          if (!res.ok()) return 0;
          const body = await res.json();
          return body.data?.[0]?.spans?.length ?? 0;
        },
        { message: 'spans in Jaeger', timeout: env.flowTimeoutMs, intervals: [1000, 2000] },
      )
      .toBeGreaterThanOrEqual(FLOWS.happyPath.length);

    const body = await (await request.get(`${env.jaegerUrl}/api/traces/${traceId}`)).json();
    const services = Object.values<{ serviceName: string }>(body.data[0].processes).map((p) => p.serviceName);
    expect(services).toEqual(
      expect.arrayContaining(['gateway', 'order-service', 'inventory-service', 'payment-service', 'notification-service']),
    );
  });
});
