import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { TEST_ENV } from '../config/env';
import type { Notification, OrderStatus } from '../api/models';

/**
 * Single entry point for test data. Values live as JSON in `test-data/`;
 * `test-data/env/<TEST_ENV>/<file>.json` (optional, only the keys that differ) is deep-merged over the base file.
 */
const dataDir = path.resolve(__dirname, '../../test-data');

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const readJson = (file: string): Json => JSON.parse(fs.readFileSync(file, 'utf8'));

function merge(base: Json, override: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(override)) {
    out[key] = isObject(value) && isObject(base[key]) ? merge(base[key], value) : value;
  }
  return out;
}

function load<T>(name: string): T {
  const base = readJson(path.join(dataDir, `${name}.json`));
  const overrideFile = path.join(dataDir, 'env', TEST_ENV, `${name}.json`);
  return (fs.existsSync(overrideFile) ? merge(base, readJson(overrideFile)) : base) as T;
}

const products = load<typeof import('../../test-data/products.json')>('products');
const cards = load<typeof import('../../test-data/cards.json')>('cards');
const orders = load<typeof import('../../test-data/orders.json')>('orders');
const messages = load<typeof import('../../test-data/messages.json')>('messages');
const auth = load<typeof import('../../test-data/auth.json')>('auth');
const domain = load<typeof import('../../test-data/domain.json')>('domain');
const platform = load<typeof import('../../test-data/platform.json')>('platform');

// ---------- Inputs ----------
/** Seeded products. `tracked` is low stock and used only by the stock-accounting tests. */
export const SKUS = products.skus;
export const UNKNOWN = { sku: products.unknownSku, orderIds: orders.unknownOrderIds };

/** Test cards understood by payment-service (decided by the last 4 digits). */
export const CARDS = cards.valid;
export const INVALID_CARDS = cards.invalid;

export const ORDER = { quantity: orders.quantity, stock: orders.stock };
export const AUTH = auth;

// ---------- Expected values ----------
export const ERRORS = messages;
export const ORDER_STATUS = domain.orderStatus as Record<keyof typeof domain.orderStatus, OrderStatus>;
export const REASONS = domain.reasons;
export const PAYMENT_STATUS = domain.paymentStatus;
export const RESERVATION_STATUS = domain.reservationStatus;
export const NOTIFICATION = {
  types: domain.notification.types as Record<keyof typeof domain.notification.types, Notification['type']>,
  status: domain.notification.status,
};
export const FORMATS = {
  transactionId: new RegExp(domain.formats.transactionId),
  passwordHash: new RegExp(domain.formats.passwordHash),
};

// ---------- Platform contract (services, Kafka) ----------
export const SERVICES = platform.services;
export const HEALTH = platform.health;
export const TRACE_STATUS = platform.traceStatus;
export const TOPICS = platform.topics;
export const EVENTS = platform.events;
export const HEADERS = platform.headers;

// ---------- Builders ----------
export const orderPayload = (o: { sku?: string; quantity?: number; cardNumber?: string } = {}) => ({
  sku: o.sku ?? SKUS.mouse,
  quantity: o.quantity ?? ORDER.quantity.default,
  cardNumber: o.cardNumber ?? CARDS.ok,
});

/** Last 4 digits, as stored and published by the services. */
export const last4 = (card: string) => card.slice(-4);

/** Card number as a user types it in the UI ("4242 4242 4242 4242"). */
export const uiCard = (card: string) => card.replace(/(\d{4})(?=\d)/g, '$1 ');

/** Fresh correlation id for a test that supplies its own. */
export const newCorrelationId = (tag?: string) =>
  [domain.correlationIdPrefix, tag, randomUUID()].filter(Boolean).join('-');
