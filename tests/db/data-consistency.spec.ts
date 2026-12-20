import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { FLOWS } from '../../src/utils/spans';
import {
  CARDS, FORMATS, NOTIFICATION, ORDER, ORDER_STATUS, PAYMENT_STATUS, REASONS, RESERVATION_STATUS, SKUS, last4, orderPayload,
} from '../../src/utils/testData';

// Verifies what each service persisted in its own schema (database-per-service).
test.describe('Database state after business flows', () => {
  test.skip(!env.db.enabled, 'DB_URL not configured - skipping DB tests');

  test('TC-DB-01 confirmed order is persisted consistently across services @smoke', async ({ shop, shopDb }) => {
    const quantity = ORDER.quantity.multiple;
    const created = await shop.createOrder(orderPayload({ sku: SKUS.laptop, quantity }));
    await shop.waitForStatus(created.id, ORDER_STATUS.confirmed);

    const order = await shopDb.order(created.id);
    expect(order).toMatchObject({
      status: ORDER_STATUS.confirmed, sku: SKUS.laptop, quantity, card_last4: last4(CARDS.ok),
      total_cents: created.totalCents, correlation_id: created.correlationId, username: env.users.standard.username,
    });
    expect(order.cancel_reason).toBeNull();

    const payment = await shopDb.payment(created.id);
    expect(payment).toMatchObject({ status: PAYMENT_STATUS.processed, amount_cents: created.totalCents, failure_reason: null });
    expect(payment.transaction_id).toMatch(FORMATS.transactionId);

    expect((await shopDb.reservation(created.id)).status).toBe(RESERVATION_STATUS.reserved);

    await shop.waitForNotification(created.id, NOTIFICATION.types.orderConfirmed);
    const notes = await shopDb.notifications(created.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: NOTIFICATION.types.orderConfirmed, status: NOTIFICATION.status.sent });
  });

  test('TC-DB-02 declined payment leaves a FAILED payment and a cancelled order', async ({ shop, shopDb }) => {
    const created = await shop.createOrder(orderPayload({ cardNumber: CARDS.declined }));
    await shop.waitForStatus(created.id, ORDER_STATUS.cancelled);

    expect(await shopDb.payment(created.id)).toMatchObject({ status: PAYMENT_STATUS.failed, failure_reason: REASONS.cardDeclined, transaction_id: null });
    expect(await shopDb.order(created.id)).toMatchObject({ status: ORDER_STATUS.cancelled, cancel_reason: REASONS.cardDeclined });
  });

  test('TC-DB-03 out-of-stock order is REJECTED in inventory and never charged', async ({ shop, shopDb }) => {
    const created = await shop.createOrder(orderPayload({ sku: SKUS.outOfStock }));
    await shop.waitForStatus(created.id, ORDER_STATUS.cancelled);

    expect((await shopDb.reservation(created.id)).status).toBe(RESERVATION_STATUS.rejected);
    expect(await shopDb.payment(created.id)).toBeUndefined();
  });

  test('TC-DB-04 every hop of a flow is stored as a trace span', async ({ shop, shopDb, traces }) => {
    const created = await shop.createOrder(orderPayload());
    await shop.waitForStatus(created.id, ORDER_STATUS.confirmed);
    const hops = FLOWS.happyPath.length;
    await expect.poll(() => shopDb.spanCount(created.correlationId), { timeout: env.flowTimeoutMs }).toBeGreaterThanOrEqual(hops);
    expect((await traces.get(created.correlationId)).spanCount).toBeGreaterThanOrEqual(hops);
  });

  test('TC-DB-05 passwords are stored hashed, never in clear text', async ({ shopDb }) => {
    const user = await shopDb.user(env.users.standard.username);
    expect(user.password_hash).not.toBe(env.users.standard.password);
    expect(user.password_hash).toMatch(FORMATS.passwordHash);
  });
});

// SKUS.tracked is used only here, so this suite owns its stock level. Serial = deterministic arithmetic.
test.describe.serial('Stock accounting', () => {
  test.skip(!env.db.enabled, 'DB_URL not configured - skipping DB tests');
  const { start, low, reserveQuantity, releaseQuantity, oversellQuantity } = ORDER.stock;

  test('TC-DB-06 reserving stock decrements inventory', async ({ shop, shopDb }) => {
    await shop.setStock(SKUS.tracked, start);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.tracked, quantity: reserveQuantity }));
    await shop.waitForStatus(created.id, ORDER_STATUS.confirmed);
    expect(await shopDb.stock(SKUS.tracked)).toBe(start - reserveQuantity);
    expect((await shop.products()).find((p) => p.sku === SKUS.tracked)?.stock).toBe(start - reserveQuantity);
  });

  test('TC-DB-07 failed payment gives the stock back (saga compensation)', async ({ shop, shopDb }) => {
    await shop.setStock(SKUS.tracked, start);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.tracked, quantity: releaseQuantity, cardNumber: CARDS.declined }));
    await shop.waitForStatus(created.id, ORDER_STATUS.cancelled);

    await expect.poll(async () => (await shopDb.reservation(created.id)).status, { timeout: env.flowTimeoutMs }).toBe(RESERVATION_STATUS.released);
    expect(await shopDb.stock(SKUS.tracked)).toBe(start);
  });

  test('TC-DB-08 cannot oversell: order above available stock is rejected', async ({ shop, shopDb }) => {
    await shop.setStock(SKUS.tracked, low);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.tracked, quantity: oversellQuantity }));
    const order = await shop.waitForStatus(created.id, ORDER_STATUS.cancelled);
    expect(order.cancelReason).toBe(REASONS.outOfStock);
    expect(await shopDb.stock(SKUS.tracked)).toBe(low);
  });
});
