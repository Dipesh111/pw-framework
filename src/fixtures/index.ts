import { test as base, expect } from '@playwright/test';
import * as allure from 'allure-js-commons';
import path from 'path';
import { env } from '../config/env';
import { ApiClient } from '../api/ApiClient';
import { AuthApi } from '../api/AuthApi';
import { ShopApi } from '../api/ShopApi';
import { TraceApi } from '../api/TraceApi';
import { DbClient } from '../db/DbClient';
import { ShopDb } from '../db/ShopDb';
import { KafkaProbe } from '../kafka/KafkaProbe';
import { LoginPage } from '../pages/LoginPage';
import { ShopPage } from '../pages/ShopPage';

type TestFixtures = {
  loginPage: LoginPage;
  shopPage: ShopPage;
  /** Unauthenticated API client (gateway). */
  api: ApiClient;
  authApi: AuthApi;
  /** Authenticated (qa_user) API helpers. */
  shop: ShopApi;
  traces: TraceApi;
  shopDb: ShopDb;
  /** auto fixture: labels every test in the Allure report (epic, feature, TC id, smoke). */
  allureMeta: void;
};
type WorkerFixtures = { authToken: string; db: DbClient; kafka: KafkaProbe };

const LAYERS: Record<string, string> = {
  ui: 'UI', e2e: 'E2E (UI + backend)', api: 'API', integration: 'Integration (trace / Kafka / OTel)', db: 'Database',
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  allureMeta: [
    async ({}, use, testInfo) => {
      const layer = path.relative(testInfo.project.testDir, testInfo.file).split(path.sep)[0];
      await allure.epic('Shop platform');
      await allure.feature(LAYERS[layer] ?? layer);
      const caseId = testInfo.title.match(/^(TC-[A-Z0-9]+-\d+)/)?.[1];
      if (caseId) await allure.tag(caseId);
      if (/@smoke/.test(testInfo.title)) await allure.tag('smoke');
      await allure.parameter('environment', env.name);
      await use();
    },
    { auto: true },
  ],

  // ---------- UI ----------
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  shopPage: async ({ page }, use) => use(new ShopPage(page)),

  // ---------- API ----------
  api: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext({
      baseURL: env.apiBaseUrl,
      extraHTTPHeaders: { Accept: 'application/json' },
    });
    await use(new ApiClient(ctx));
    await ctx.dispose();
  },
  authApi: async ({ api }, use) => use(new AuthApi(api)),

  authToken: [
    async ({ playwright }, use) => {
      const ctx = await playwright.request.newContext({ baseURL: env.apiBaseUrl });
      const res = await ctx.post('/api/auth/login', { data: env.users.standard });
      if (!res.ok()) throw new Error(`Login failed in authToken fixture: ${res.status()} ${await res.text()}`);
      const { token } = await res.json();
      await ctx.dispose();
      await use(token);
    },
    { scope: 'worker' },
  ],

  shop: async ({ playwright, authToken }, use) => {
    const ctx = await playwright.request.newContext({
      baseURL: env.apiBaseUrl,
      extraHTTPHeaders: { Authorization: `Bearer ${authToken}`, Accept: 'application/json' },
    });
    const client = new ApiClient(ctx);
    await use(new ShopApi(client));
    await ctx.dispose();
  },
  traces: async ({ playwright, authToken }, use) => {
    const ctx = await playwright.request.newContext({
      baseURL: env.apiBaseUrl,
      extraHTTPHeaders: { Authorization: `Bearer ${authToken}` },
    });
    await use(new TraceApi(new ApiClient(ctx)));
    await ctx.dispose();
  },

  // ---------- DB (lazy; tests skip themselves when DB_URL is not set) ----------
  db: [
    async ({}, use) => {
      const db = new DbClient();
      await use(db);
      await db.close();
    },
    { scope: 'worker' },
  ],
  shopDb: async ({ db }, use) => use(new ShopDb(db)),

  // ---------- Kafka (worker-scoped consumer; no-op when KAFKA_BROKERS is not set) ----------
  kafka: [
    async ({}, use) => {
      const probe = new KafkaProbe();
      await probe.start();
      await use(probe);
      await probe.stop();
    },
    { scope: 'worker' },
  ],
});

export { expect };
