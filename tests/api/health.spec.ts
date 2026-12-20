import { test, expect } from '../../src/fixtures';

test('TC-HEALTH-01 all microservices report healthy @smoke', async ({ api }) => {
  const res = await api.get('/api/health');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.status).toBe('ok');
  expect(body.services).toEqual({
    auth: 'up', inventory: 'up', order: 'up', payment: 'up', notification: 'up', trace: 'up',
  });
});
