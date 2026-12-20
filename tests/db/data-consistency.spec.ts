import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { CARDS, SKUS, orderPayload } from '../../src/utils/testData';

// Verifies what each service persisted in its own schema (database-per-service).
test.describe('Database state after business flows', () => {
  test.skip(!env.db.enabled, 'DB_URL not configured - skipping DB tests');

  test('TC-DB-01 confirmed order is persisted consistently across services @smoke', async ({ shop, shopDb }) => {
    const created = await shop.createOrder(orderPayload({ sku: SKUS.laptop, quantity: 2 }));
    await shop.waitForStatus(created.id, 'CONFIRMED');

    const order = await shopDb.order(created.id);
    expect(order).toMatchObject({
      status: 'CONFIRMED', sku: SKUS.laptop, quantity: 2, card_last4: '4242',
      total_cents: created.totalCents, correlation_id: created.correlationId, username: env.users.standard.username,
    });
    expect(order.cancel_reason).toBeNull();

    const payment = await shopDb.payment(created.id);
    expect(payment).toMatchObject({ status: 'PROCESSED', amount_cents: created.totalCents, failure_reason: null });
    expect(payment.transaction_id).toMatch(/^txn_/);

    expect((await shopDb.reservation(created.id)).status).toBe('RESERVED');

    await shop.waitForNotification(created.id, 'ORDER_CONFIRMED');
    const notes = await shopDb.notifications(created.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: 'ORDER_CONFIRMED', status: 'SENT' });
  });

  test('TC-DB-02 declined payment leaves a FAILED payment and a cancelled order', async ({ shop, shopDb }) => {
    const created = await shop.createOrder(orderPayload({ cardNumber: CARDS.declined }));
    await shop.waitForStatus(created.id, 'CANCELLED');

    expect(await shopDb.payment(created.id)).toMatchObject({ status: 'FAILED', failure_reason: 'card_declined', transaction_id: null });
    expect(await shopDb.order(created.id)).toMatchObject({ status: 'CANCELLED', cancel_reason: 'card_declined' });
  });

  test('TC-DB-03 out-of-stock order is REJECTED in inventory and never charged', async ({ shop, shopDb }) => {
    const created = await shop.createOrder(orderPayload({ sku: SKUS.outOfStock }));
    await shop.waitForStatus(created.id, 'CANCELLED');

    expect((await shopDb.reservation(created.id)).status).toBe('REJECTED');
    expect(await shopDb.payment(created.id)).toBeUndefined();
  });

  test('TC-DB-04 every hop of a flow is stored as a trace span', async ({ shop, shopDb, traces }) => {
    const created = await shop.createOrder(orderPayload());
    await shop.waitForStatus(created.id, 'CONFIRMED');
    await expect.poll(() => shopDb.spanCount(created.correlationId), { timeout: env.flowTimeoutMs }).toBeGreaterThanOrEqual(12);
    expect((await traces.get(created.correlationId)).spanCount).toBeGreaterThanOrEqual(12);
  });

  test('TC-DB-05 passwords are stored hashed, never in clear text', async ({ shopDb }) => {
    const user = await shopDb.user(env.users.standard.username);
    expect(user.password_hash).not.toBe(env.users.standard.password);
    expect(user.password_hash).toMatch(/^\$2[aby]\$/);
  });
});

// SKU-TRACKED is used only here, so this suite owns its stock level. Serial = deterministic arithmetic.
test.describe.serial('Stock accounting', () => {
  test.skip(!env.db.enabled, 'DB_URL not configured - skipping DB tests');
  const START = 100;

  test('TC-DB-06 reserving stock decrements inventory', async ({ shop, shopDb }) => {
    await shop.setStock(SKUS.tracked, START);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.tracked, quantity: 3 }));
    await shop.waitForStatus(created.id, 'CONFIRMED');
    expect(await shopDb.stock(SKUS.tracked)).toBe(START - 3);
    expect((await shop.products()).find((p) => p.sku === SKUS.tracked)?.stock).toBe(START - 3);
  });

  test('TC-DB-07 failed payment gives the stock back (saga compensation)', async ({ shop, shopDb }) => {
    await shop.setStock(SKUS.tracked, START);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.tracked, quantity: 4, cardNumber: CARDS.declined }));
    await shop.waitForStatus(created.id, 'CANCELLED');

    await expect.poll(async () => (await shopDb.reservation(created.id)).status, { timeout: env.flowTimeoutMs }).toBe('RELEASED');
    expect(await shopDb.stock(SKUS.tracked)).toBe(START);
  });

  test('TC-DB-08 cannot oversell: order above available stock is rejected', async ({ shop, shopDb }) => {
    await shop.setStock(SKUS.tracked, 2);
    const created = await shop.createOrder(orderPayload({ sku: SKUS.tracked, quantity: 5 }));
    const order = await shop.waitForStatus(created.id, 'CANCELLED');
    expect(order.cancelReason).toBe('out_of_stock');
    expect(await shopDb.stock(SKUS.tracked)).toBe(2);
  });
});
