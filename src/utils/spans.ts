export interface Span {
  spanId: string;
  service: string;
  kind: 'http' | 'produce' | 'consume';
  name: string;
  status: 'ok' | 'error';
  startedAtMs: number;
  durationMs: number;
  detail: Record<string, unknown>;
}

export interface Trace {
  correlationId: string;
  otelTraceId: string;
  spanCount: number;
  services: string[];
  status: 'ok' | 'error';
  durationMs: number;
  spans: Span[];
}

export interface SpanMatcher {
  service: string;
  kind: Span['kind'];
  name: string;
}

export const http = (service: string, name: string): SpanMatcher => ({ service, kind: 'http', name });
export const produced = (service: string, topic: string, type: string): SpanMatcher => ({ service, kind: 'produce', name: `${topic}:${type}` });
export const consumed = (service: string, topic: string, type: string): SpanMatcher => ({ service, kind: 'consume', name: `${topic}:${type}` });

/** Checks that `expected` appears in `spans` as an ordered subsequence. */
export function findSequence(spans: Span[], expected: SpanMatcher[]): { matched: boolean; missing?: SpanMatcher } {
  let i = 0;
  for (const s of spans) {
    const e = expected[i];
    if (e && s.service === e.service && s.kind === e.kind && s.name === e.name) i++;
  }
  return i === expected.length ? { matched: true } : { matched: false, missing: expected[i] };
}

// ---- Known flows (the contract of the system's event choreography) ----
const O = 'orders.events', I = 'inventory.events', P = 'payments.events', N = 'notifications.events';

export const FLOWS = {
  /** POST /api/orders -> reserve -> pay -> confirm -> notify */
  happyPath: [
    http('gateway', 'POST /api/orders'),
    http('order-service', 'POST /orders'),
    http('inventory-service', 'GET /products/:sku'),
    produced('order-service', O, 'OrderCreated'),
    consumed('inventory-service', O, 'OrderCreated'),
    produced('inventory-service', I, 'StockReserved'),
    consumed('payment-service', I, 'StockReserved'),
    produced('payment-service', P, 'PaymentProcessed'),
    consumed('order-service', P, 'PaymentProcessed'),
    produced('order-service', O, 'OrderConfirmed'),
    consumed('notification-service', O, 'OrderConfirmed'),
    produced('notification-service', N, 'NotificationSent'),
  ],
  /** payment declined -> order cancelled -> notify (order branch) */
  paymentDeclined: [
    http('gateway', 'POST /api/orders'),
    produced('order-service', O, 'OrderCreated'),
    produced('inventory-service', I, 'StockReserved'),
    produced('payment-service', P, 'PaymentFailed'),
    consumed('order-service', P, 'PaymentFailed'),
    produced('order-service', O, 'OrderCancelled'),
    consumed('notification-service', O, 'OrderCancelled'),
    produced('notification-service', N, 'NotificationSent'),
  ],
  /** payment declined -> stock released (compensation branch; runs in parallel with the order branch) */
  paymentDeclinedCompensation: [
    produced('payment-service', P, 'PaymentFailed'),
    consumed('inventory-service', P, 'PaymentFailed'),
    produced('inventory-service', I, 'StockReleased'),
  ],
  /** no stock -> order cancelled, payment never attempted */
  outOfStock: [
    http('gateway', 'POST /api/orders'),
    produced('order-service', O, 'OrderCreated'),
    consumed('inventory-service', O, 'OrderCreated'),
    produced('inventory-service', I, 'StockRejected'),
    consumed('order-service', I, 'StockRejected'),
    produced('order-service', O, 'OrderCancelled'),
    produced('notification-service', N, 'NotificationSent'),
  ],
};
