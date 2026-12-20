import { defineConfig, devices, Project } from '@playwright/test';
import { env } from './src/config/env';
import { cloudWsEndpoint } from './src/config/cloud';

const isCI = !!process.env.CI;
const AUTH_FILE = 'playwright/.auth/user.json';
const UI_MATCH = /(ui|e2e)\/.*\.spec\.ts/;

// Cloud projects only exist when CLOUD_PROVIDER is set (keeps local runs clean).
const cloudProjects: Project[] =
  env.cloud.provider === 'none'
    ? []
    : [
        { name: 'cloud-chrome', device: devices['Desktop Chrome'], browser: 'chrome' as const },
        { name: 'cloud-firefox', device: devices['Desktop Firefox'], browser: 'firefox' as const },
        { name: 'cloud-webkit', device: devices['Desktop Safari'], browser: 'webkit' as const },
      ].map(({ name, device, browser }) => ({
        name,
        testMatch: UI_MATCH,
        dependencies: ['setup'],
        use: {
          ...device,
          storageState: AUTH_FILE,
          connectOptions: { wsEndpoint: cloudWsEndpoint(browser), timeout: 120_000 },
        },
      }));

export default defineConfig({
  testDir: './tests',
  outputDir: 'test-results',
  globalSetup: './src/config/global-setup.ts',
  timeout: 90_000, // async flows (Kafka hops) need headroom
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: env.cloud.provider !== 'none' ? env.cloud.workers : isCI ? 4 : undefined,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'reports/html' }],
    ['junit', { outputFile: 'reports/junit/results.xml' }],
    ['json', { outputFile: 'reports/json/results.json' }],
    [
      'allure-playwright',
      {
        resultsDir: 'allure-results',
        detail: true,
        suiteTitle: false,
        environmentInfo: {
          TEST_ENV: env.name,
          BASE_URL: env.baseUrl,
          EXECUTION: env.cloud.provider === 'none' ? 'local browsers' : env.cloud.provider,
          DB_CHECKS: env.db.enabled ? 'enabled' : 'skipped',
          KAFKA_CHECKS: env.kafka.enabled ? 'enabled' : 'skipped',
          JENKINS_BUILD: process.env.BUILD_URL ?? 'n/a',
        },
        categories: [
          { name: 'Async flow timeout (saga did not complete)', messageRegex: '.*(should become|not seen within|trace .*).*' },
          { name: 'Stack unavailable', messageRegex: '.*(Stack not healthy|ECONNREFUSED|502|503).*' },
          { name: 'Product defect', matchedStatuses: ['failed'] },
        ],
      },
    ],
  ],
  use: {
    baseURL: env.baseUrl,
    testIdAttribute: 'data-test',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: { slowMo: Number(process.env.PW_SLOWMO || 0) },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    // Logs in once through the UI and saves the session for browser projects
    { name: 'setup', testMatch: /.*\.setup\.ts/ },

    // ---- Browsers: local / container ----
    ...(['chromium', 'firefox', 'webkit'] as const).map((b) => ({
      name: b,
      testMatch: UI_MATCH,
      dependencies: ['setup'],
      use: {
        ...devices[{ chromium: 'Desktop Chrome', firefox: 'Desktop Firefox', webkit: 'Desktop Safari' }[b]],
        storageState: AUTH_FILE,
      },
    })),

    // ---- No browser needed ----
    { name: 'api', testMatch: /api\/.*\.spec\.ts/ },
    { name: 'db', testMatch: /db\/.*\.spec\.ts/ },
    { name: 'integration', testMatch: /integration\/.*\.spec\.ts/ }, // traces + Kafka events

    // ---- Browsers: cloud (BrowserStack / LambdaTest) ----
    ...cloudProjects,
  ],
});
