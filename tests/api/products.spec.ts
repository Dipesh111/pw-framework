import { test, expect } from '../../src/fixtures';
import { SKUS } from '../../src/utils/testData';

test.describe('Products API', () => {
  test('TC-PROD-01 requires authentication', async ({ api }) => {
    expect((await api.get('/api/products')).status()).toBe(401);
  });

  test('TC-PROD-02 lists seeded products @smoke', async ({ shop }) => {
    const products = await shop.products();
    const skus = products.map((p) => p.sku);
    expect(skus).toEqual(expect.arrayContaining(Object.values(SKUS)));
    expect(products.find((p) => p.sku === SKUS.outOfStock)?.stock).toBe(0);
    for (const p of products) {
      expect(p).toMatchObject({ sku: expect.any(String), name: expect.any(String), priceCents: expect.any(Number), stock: expect.any(Number) });
    }
  });

  test('TC-PROD-03 stock endpoint validates input', async ({ shop }) => {
    const res = await shop.setStockRaw(SKUS.mouse, -5);
    expect(res.status()).toBe(400);
  });

  test('TC-PROD-04 stock endpoint -> 404 for unknown sku', async ({ shop }) => {
    const res = await shop.setStockRaw('NOPE', 1);
    expect(res.status()).toBe(404);
  });
});
