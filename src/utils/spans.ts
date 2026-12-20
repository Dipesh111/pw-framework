import { EVENTS, SERVICES, TOPICS } from './testData';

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
const O = TOPICS.orders, I = TOPICS.inventory, P = TOPICS.payments, N = TOPICS.notifications;
const { gateway: GW, order: ORD, inventory: INV, payment: PAY, notification: NOTIF } = SERVICES;
const E = EVENTS;

export const FLOWS = {
  /** POST /api/orders -> reserve -> pay -> confirm -> notify */
  happyPath: [
    http(GW, 'POST /api/orders'),
    http(ORD, 'POST /orders'),
    http(INV, 'GET /products/:sku'),
    produced(ORD, O, E.orderCreated),
    consumed(INV, O, E.orderCreated),
    produced(INV, I, E.stockReserved),
    consumed(PAY, I, E.stockReserved),
    produced(PAY, P, E.paymentProcessed),
    consumed(ORD, P, E.paymentProcessed),
    produced(ORD, O, E.orderConfirmed),
    consumed(NOTIF, O, E.orderConfirmed),
    produced(NOTIF, N, E.notificationSent),
  ],
  /** payment declined -> order cancelled -> notify (order branch) */
  paymentDeclined: [
    http(GW, 'POST /api/orders'),
    produced(ORD, O, E.orderCreated),
    produced(INV, I, E.stockReserved),
    produced(PAY, P, E.paymentFailed),
    consumed(ORD, P, E.paymentFailed),
    produced(ORD, O, E.orderCancelled),
    consumed(NOTIF, O, E.orderCancelled),
    produced(NOTIF, N, E.notificationSent),
  ],
  /** payment declined -> stock released (compensation branch; runs in parallel with the order branch) */
  paymentDeclinedCompensation: [
    produced(PAY, P, E.paymentFailed),
    consumed(INV, P, E.paymentFailed),
    produced(INV, I, E.stockReleased),
  ],
  /** no stock -> order cancelled, payment never attempted */
  outOfStock: [
    http(GW, 'POST /api/orders'),
    produced(ORD, O, E.orderCreated),
    consumed(INV, O, E.orderCreated),
    produced(INV, I, E.stockRejected),
    consumed(ORD, I, E.stockRejected),
    produced(ORD, O, E.orderCancelled),
    produced(NOTIF, N, E.notificationSent),
  ],
};
