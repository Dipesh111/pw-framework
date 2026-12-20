import { test, expect } from '../../src/fixtures';
import { env } from '../../src/config/env';
import { AUTH, ERRORS } from '../../src/utils/testData';

test.describe('Auth API', () => {
  test('TC-AUTH-01 login returns a token @smoke', async ({ authApi }) => {
    const res = await authApi.login(env.users.standard.username, env.users.standard.password);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.token).toEqual(expect.any(String));
    expect(body.user.username).toBe(env.users.standard.username);
  });

  test('TC-AUTH-02 wrong password -> 401', async ({ authApi }) => {
    const res = await authApi.login(env.users.standard.username, AUTH.wrongPassword);
    expect(res.status()).toBe(401);
    expect((await res.json()).error).toBe(ERRORS.invalidCredentials);
  });

  test('TC-AUTH-03 missing fields -> 400', async ({ api }) => {
    const res = await api.post('/api/auth/login', { data: {} });
    expect(res.status()).toBe(400);
  });

  test('TC-AUTH-04 locked user -> 403', async ({ authApi }) => {
    const res = await authApi.login(env.users.locked.username, env.users.locked.password);
    expect(res.status()).toBe(403);
  });

  test('TC-AUTH-05 /me requires a token', async ({ authApi }) => {
    expect((await authApi.me()).status()).toBe(401);
  });

  test('TC-AUTH-06 /me returns the current user for a valid token', async ({ authApi, authToken }) => {
    const res = await authApi.me(authToken);
    expect(res.status()).toBe(200);
    expect((await res.json()).username).toBe(env.users.standard.username);
  });

  test('TC-AUTH-07 garbage token -> 401', async ({ authApi }) => {
    expect((await authApi.me(AUTH.malformedToken)).status()).toBe(401);
  });
});
