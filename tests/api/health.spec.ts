import { test, expect } from '../../src/fixtures';
import { HEALTH } from '../../src/utils/testData';

test('TC-HEALTH-01 all microservices report healthy @smoke', async ({ api }) => {
  const res = await api.get('/api/health');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.status).toBe(HEALTH.ok);
  expect(body.services).toEqual(Object.fromEntries(HEALTH.components.map((c) => [c, HEALTH.up])));
});
