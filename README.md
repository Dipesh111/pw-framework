# pw-framework: Playwright test automation

Production-style test framework (TypeScript + Playwright) for the **shop-app** (separate repo, `dipesh111/shop-app`).
It covers **UI, API, DB, Kafka events and distributed-trace (Jaeger) checks**, and runs locally, in GitHub Actions and in Jenkins.

This repo contains tests only. The application lives in `shop-app`; its pipeline checks this repo out and runs it after every change.

## 1. Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | 22 or newer | `node -v` |
| Git | any | `git --version` |
| OpenSSH client | built into Windows 10/11 | `ssh -V` |
| Docker Desktop | only for Jenkins or a local app stack | `docker -v` |

## 2. First-time setup

```bash
git clone https://github.com/dipesh111/pw-framework.git
cd pw-framework
npm ci
npx playwright install chromium     # add firefox webkit if you want all browsers
```

### 2.1 Choose an environment

The environment is set by `TEST_ENV`. Its settings come from `env/.env.<TEST_ENV>`.

| TEST_ENV | Target | File |
|---|---|---|
| `qa` | The shared cloud VM (default for CI and Jenkins) | `env/.env.qa` |
| `local` | A stack started on your own machine from the shop-app repo | `env/.env.local` |

PowerShell: `$env:TEST_ENV="qa"`  |  bash: `export TEST_ENV=qa`

### 2.2 Settings and credentials

Order of precedence (highest first): real environment variables (CI secrets) > `env/.env.<TEST_ENV>` > `.env.secrets`.

These four are **required**. If one is missing, the test stops with `Missing setting STD_USER...`:

```
STD_USER=qa_user
STD_PASSWORD=Password123!
LOCKED_USER=locked_user
LOCKED_PASSWORD=Password123!
```

Those are demo accounts of the demo shop. For a real system never commit passwords: put them in `.env.secrets` (git-ignored) locally, and in GitHub secrets / Jenkins credentials in CI.

Create `.env.secrets` in the repo root (never commit it). For the `qa` environment it also holds the tunnelled DB, Kafka and Jaeger addresses:

```
DB_URL=postgres://shop:shop@localhost:15432/shop
KAFKA_BROKERS=localhost:29092
JAEGER_URL=http://localhost:16686
```

All available settings are listed in `.env.example`.

### 2.3 SSH tunnel (DB, Kafka and Jaeger checks on the cloud VM)

Only port 8080 (the app) is public. Postgres, Kafka and Jaeger are reachable only through an SSH tunnel. Keep this terminal open while you test:

```powershell
ssh -i "$HOME\Downloads\ssh-key-2026-12-20.key" -N -L 15432:localhost:5432 -L 29092:localhost:29092 -L 16686:localhost:16686 -L 8090:localhost:8090 ubuntu@137.23.34.158
```

Without the tunnel, UI and API tests still run; DB, Kafka and Jaeger tests are skipped. The VM's public IP may change if the VM is recreated.

### 2.4 Access details (demo environment)

Demo values for the test VM only. Never reuse them for anything real.

| What | Value |
|---|---|
| App (UI + API) | http://137.23.34.158:8080 |
| Normal user | `qa_user` / `Password123!` |
| Locked user | `locked_user` / `Password123!` (locked on purpose) |
| Postgres (needs tunnel) | host `localhost`, port `15432`, database `shop`, user `shop`, password `shop` |
| Postgres URL | `postgres://shop:shop@localhost:15432/shop` |
| Jaeger UI (needs tunnel) | http://localhost:16686 (no login) |
| Kafka UI (needs tunnel) | http://localhost:8090 (no login) |
| Kafka brokers (needs tunnel) | `localhost:29092` |

Test cards: `4242424242424242` succeeds, `4000000000000002` is declined, `4000000000009995` has insufficient funds.
Test SKUs: `SKU-LAPTOP`, `SKU-MOUSE`, `SKU-TRACKED`, `SKU-OOS` (out of stock on purpose).
The same values are defined in `test-data/` and `env/`; change them there, not in the tests.

## 3. Run the tests

```bash
npm run typecheck                 # compile check, run before every push
npm run test:smoke                # fast @smoke subset (UI + API)
npx playwright test --project=setup --project=chromium --project=api --project=db --project=integration   # everything
npm run test:api                  # one layer: api | db | integration | ui
npm run test:headed               # watch the browser
npm run test:debug                # Playwright inspector
npx playwright test tests/api/orders.spec.ts -g "TC-ORD-03"   # one file / one test
```

Expected result against a healthy qa VM with the tunnel open: all tests pass (58 at the time of writing).

### Reports

- Playwright HTML: `npm run report`
- Allure: `npm run allure:generate` then `npm run allure:open`
- In CI the reports are uploaded as artifacts (GitHub: the run page, Jenkins: the build page).

## 4. Where things live

```
src/
  pages/        Page objects (BasePage, LoginPage, ShopPage). Locators and UI actions only, no assertions of business rules.
  api/          Typed API clients (AuthApi, ShopApi, TraceApi) on top of ApiClient.
  db/           DbClient + ShopDb (read-only queries used for verification).
  kafka/        KafkaProbe: reads domain events from the topics.
  fixtures/     Dependency injection: gives each test its pages, API clients, db, kafka.
  config/       env.ts (settings), global-setup.ts (waits for /api/health), cloud.ts (BrowserStack/LambdaTest).
  utils/        testData.ts (loads test-data/), spans.ts (expected trace flows), logger.ts.
test-data/      ALL test data as JSON (products, cards, quantities, error messages, service names, topics).
tests/
  ui/ api/ db/ integration/ e2e/   Specs grouped by layer.
  auth.setup.ts                    Logs in once and saves the session for UI tests.
env/            Per-environment settings (.env.local, .env.qa).
```

## 5. Test data rules

- No literals in specs or page objects. Import from `src/utils/testData.ts`, for example `SKUS.mouse`, `CARDS.declined`, `ORDER.quantity.max`, `ERRORS.invalidCard`.
- To change a value, edit the JSON in `test-data/`. To use different values in one environment, add `test-data/env/<TEST_ENV>/<file>.json` with only the keys that differ; it is merged over the base file.
- Values that must be new on every run (names, correlation ids) come from `unique('prefix')` and `newCorrelationId()`.
- Credentials never go into `test-data/`; they come from env settings (section 2.2).

## 6. Writing a new test

1. **Data**: add the values to the right JSON file in `test-data/`.
2. **Page object** (UI): add locators and actions to the page class in `src/pages/`, or create a new class that extends `BasePage` and register it in `src/fixtures/index.ts`.
3. **API client** (API): add a typed method in `src/api/`.
4. **Spec**: create `tests/<layer>/<name>.spec.ts`:

```ts
import { test, expect } from '../../src/fixtures';
import { SKUS, CARDS, ERRORS, orderPayload } from '../../src/utils/testData';

test.describe('Orders', () => {
  test('TC-ORD-20 declined card cancels the order @smoke', async ({ shop }) => {
    const created = await shop.createOrder(orderPayload({ sku: SKUS.mouse, cardNumber: CARDS.declined }));
    const order = await shop.waitForStatus(created.id, 'CANCELLED'); // saga is async, so poll
    expect(order.status).toBe('CANCELLED');
  });
});
```

Conventions:
- Title starts with a test-case id `TC-AREA-nn`; the Allure id is taken from it automatically.
- Add `@smoke` to the title for tests that must run on every build.
- The Allure epic/feature come from the folder; no manual labels needed.
- Tests must be independent: create their own data (`unique()`), never rely on another test's leftovers.
- Wait for conditions, never fixed sleeps (`expect.poll`, web-first assertions).

## 7. CI/CD

| Where | Trigger | What it does |
|---|---|---|
| GitHub Actions `ci.yml` (this repo) | push to `main`, PRs, nightly (weekdays 02:00 IST), manual | typecheck, opens the SSH tunnel, runs tests on qa |
| shop-app `ci.yml` | pull request in shop-app | boots the stack in the runner, runs these tests (`TEST_ENV=local`) |
| shop-app `deploy.yml` | push to `main` in shop-app | deploys to the VM, then runs smoke/full tests on qa |
| Jenkins (`Jenkinsfile`) | manual, weekdays ~02:00 | runs in the Playwright Docker image, publishes reports |

Required GitHub secrets: `BASE_URL`, `VM_HOST`, `VM_USER`, `VM_SSH_KEY`. The credentials from 2.2 must be present in `env/.env.qa` or as secrets.

### Jenkins (on your laptop, Docker)

- Start: `docker start jenkins`, open http://localhost:9090.
- Job: Pipeline from SCM, repo `https://github.com/dipesh111/pw-framework.git`, branch `*/main`, script `Jenkinsfile`.
- Build with Parameters: choose `TEST_ENV` (`qa` default) and the suite.
- The Playwright Docker image tag in the `Jenkinsfile` must match the `@playwright/test` version in `package.json`.

### Cloud browsers (optional)

Set `CLOUD_PROVIDER=browserstack` (or `lambdatest`) plus `CLOUD_USERNAME` and `CLOUD_ACCESS_KEY`, then `npm run test:browserstack`. Not exercised yet (no accounts).

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Missing setting STD_USER` | Add the four credential lines (2.2). |
| DB / Kafka / Jaeger tests skipped | Tunnel not open or `.env.secrets` missing (2.2, 2.3). |
| `Stack not healthy` / timeouts at start | VM down or IP changed; open `http://<VM IP>:8080/api/health`. |
| `address already in use` on 29092 | The tunnel and a local stack both use it; close one. |
| Browser version error | Run `npx playwright install` after updating Playwright. |
| `ssh: Permission denied (publickey)` | Wrong key path, or key file permissions too open. |
