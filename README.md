# Playwright framework + event-driven demo shop

A production-style test framework **and** a system under test (SUT) to run it against:

* **SUT** (`backend/`): 7 Node microservices - `gateway` (UI + REST), `auth`, `inventory`, `order`, `payment`, `notification`, `trace` - talking over **REST** (sync) and **Kafka** (async), with **Postgres** (one schema per service).
* **Framework** (`src/`, `tests/`): Playwright + TypeScript covering **UI, API, DB, Kafka events and distributed-trace assertions**, runnable **locally, in Jenkins, and on BrowserStack / LambdaTest**.

## How the system works

```
Browser -> gateway :8080 --REST--> auth | inventory | order | trace | notification
                                     order --REST (price lookup)--> inventory
POST /api/orders
  order-service     -> orders.events      OrderCreated
  inventory-service -> inventory.events   StockReserved | StockRejected(out_of_stock)
  payment-service   -> payments.events    PaymentProcessed | PaymentFailed(card_declined / insufficient_funds)
  inventory-service    StockReleased      (compensation after PaymentFailed)
  order-service     -> orders.events      OrderConfirmed | OrderCancelled
  notification-svc  -> notifications.events NotificationSent
every service  -> trace.events  (span per HTTP call / publish / consume, keyed by x-correlation-id)
trace-service  -> GET /api/traces/{correlationId}   (the whole journey, ordered)
```

Test data (public demo credentials): users `qa_user` / `locked_user`, password `Password123!`.
Products: `SKU-LAPTOP`, `SKU-MOUSE`, `SKU-TRACKED` (stock tests), `SKU-OOS` (stock 0).
Cards: `4242424242424242` ok, `4000000000000002` declined, `4000000000009995` insufficient funds.

> Exactly **5 Kafka topics** are used so it also fits free managed Kafka tiers (Aiven free = 5 topics).

## Tech stack

| Area | Technology |
|---|---|
| Test framework | Playwright Test 1.49.1, TypeScript 5.7, Node.js 20+ |
| Test layers | Page Object Model, custom fixtures, typed API clients, `pg` (DB), `kafkajs` (Kafka probe), `dotenv` (env config) |
| App services | Node.js 20, Express 4, JWT (`jsonwebtoken`), `bcryptjs`, `kafkajs`, `pg` |
| Messaging | Apache Kafka 3.8 (KRaft, no ZooKeeper), 5 topics; REST for synchronous calls |
| Database | PostgreSQL 16, one schema per service |
| Tracing | Custom correlation-id spans over Kafka, optional OpenTelemetry (OTLP) to Jaeger 1.62 |
| Containers | Docker, Docker Compose v2 (Kafka UI optional) |
| CI/CD | Jenkins (declarative pipeline), GitHub Actions (CI + deploy) |
| Cloud browsers | BrowserStack, LambdaTest (Playwright CDP) |
| Free hosting | Oracle Cloud Always Free VM; optional Aiven free Kafka + Postgres |
| Reporting | Allure Report 3 (`allure-playwright`), Playwright HTML, JUnit XML, JSON |
| Docs | Mermaid diagrams, generated test-case catalogue |

## Allure reporting
Every run writes `allure-results/` (together with the Playwright HTML, JUnit and JSON reports).
```bash
npm run allure:clean                 # start from a clean slate (stale results would be mixed in otherwise)
npm run test:local
npm run allure:generate && npm run allure:open
```
What you get: tests grouped by epic *Shop platform* and feature (UI / API / Integration / Database / E2E), the `TC-xxx-nn` id and `smoke` as tags, steps, screenshots / video / Playwright trace on failures, the full cross-service trace JSON attached to every trace-based test, environment info (env, URL, local vs cloud, DB/Kafka checks), failure categories (async-flow timeout, stack unavailable, product defect) and history trends across Jenkins builds.
CI: GitHub Actions uploads `allure-results` + `allure-report` as artifacts; Jenkins publishes an **Allure Report** link and archives both folders. Jenkins' default CSP blocks the report's JavaScript - either relax it for HTML Publisher or serve the archived `allure-report` with `npm run allure:open`.

## Docs
* [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) - system, order-flow, framework and CI/CD diagrams (PNG + Mermaid in `docs/diagrams/`)
* [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) - free-cloud deployment runbook (`deploy/cloud-init.yaml` makes it a paste-and-go)
* [`docs/TEST_CASES.md`](docs/TEST_CASES.md) - all numbered test cases (`npm run docs:cases` regenerates it); run one with `--grep TC-ORD-03`
* `npm run test:demo` - headed, slow-motion run of the end-to-end flows for live demos

## What the tests cover

| Project | Folder | Examples |
|---|---|---|
| `chromium/firefox/webkit` | `tests/ui`, `tests/e2e` | login, place order, status goes PENDING->CONFIRMED/CANCELLED, trace panel, UI action -> backend verification |
| `api` | `tests/api` | health of all services, auth, validation matrix, order lifecycle, correlation-id propagation |
| `integration` | `tests/integration` | **trace assertions** (ordered hops across services, saga compensation) and **Kafka contracts** (topic, payload, headers) |
| `db` | `tests/db` | rows in each service schema, stock accounting, password hashing, spans persisted |
| `cloud-*` | same as browsers | same UI/e2e tests on BrowserStack / LambdaTest |

Tests tagged `@smoke` run with `npm run test:smoke`. DB and Kafka tests **skip automatically** when `DB_URL` / `KAFKA_BROKERS` are not reachable, so the same suite works against a remote stack.

## 1. Run locally

```bash
npm install                      # commit package-lock.json afterwards
npx playwright install --with-deps
npm run stack:up                 # builds + starts Kafka, Postgres, 7 services (waits until healthy)
npm run test:local               # chromium + api + db + integration   (TEST_ENV=local)
npm run report                   # HTML report
npm run stack:down
```
Handy: `npm run test:ui:all` (3 browsers), `npm run test:smoke`, `npm run test:headed`, `npm run test:debug`.
Kafka UI: `docker compose --profile infra --profile tools up -d` -> http://localhost:8090.
Trace example: `curl -H "Authorization: Bearer <token>" http://localhost:8080/api/traces/<correlationId>`.

## 2. Host the SUT for free

Free hosting reality check (verified Dec 2026):
* **Oracle Cloud Always Free ARM VM** is the best fit (runs the whole compose stack). Oracle reduced the free allowance to **2 OCPU / 12 GB** in June 2026 - still plenty. Needs a credit card for sign-up; ARM capacity can be scarce in some regions.
* **Aiven free tier** offers managed **Kafka** (5 topics, 2 partitions each, 250 KiB/s, 3-day retention, powers off when idle) and **Postgres** (1 GB).
* Platforms that sleep idle services (Render free, etc.) are a poor fit: Kafka consumers stop while asleep.

**Option A - everything on one VM (recommended)**
1. Create an Ubuntu VM (>= 4 GB RAM), open TCP **8080** in the provider's firewall/security list.
2. `ssh` in and run `deploy/vm-bootstrap.sh <your-repo-url>` (installs Docker, opens the port, generates `JWT_SECRET`, starts the stack).
3. Put the URL in `env/.env.qa` (`BASE_URL=http://<vm-ip>:8080`) and run `TEST_ENV=qa npx playwright test --project=chromium --project=api --project=integration`.
4. Redeploy later with `ssh vm 'cd app && ./deploy/update.sh'`.
5. Postgres (5432) and Kafka (29092) listen on the VM's localhost only. To run DB/Kafka assertions remotely, open a tunnel:
   `ssh -L 5432:localhost:5432 -L 29092:localhost:29092 ubuntu@<vm-ip>` and set `DB_URL=postgres://shop:shop@localhost:5432/shop`, `KAFKA_BROKERS=localhost:29092` in `.env.secrets`. Without a tunnel the trace API still verifies the downstream flow over HTTP.

**Option B - managed Kafka + Postgres (Aiven free) and services anywhere**
Create the Kafka + Postgres services, create the 5 topics (`orders.events`, `inventory.events`, `payments.events`, `notifications.events`, `trace.events`), then on any Docker host create `.env`:
```
DATABASE_URL=postgres://...aivencloud.com:PORT/defaultdb?sslmode=require
KAFKA_BROKERS=host:port
KAFKA_SSL=true
KAFKA_CA_FILE=/certs/ca.pem         # put ca.pem / service.cert / service.key in ./certs (git-ignored)
KAFKA_CERT_FILE=/certs/service.cert
KAFKA_KEY_FILE=/certs/service.key
# or SASL: KAFKA_SASL_USERNAME / KAFKA_SASL_PASSWORD / KAFKA_SASL_MECHANISM=scram-sha-256
JWT_SECRET=<random>
```
then `docker compose up -d --build --wait` (no `--profile infra`). If the free Kafka service has powered off, reactivate it in the Aiven console first (the suite's warm-up waits up to 3 min for the stack to become healthy).

Demo-only warnings: credentials are public in this repo and `ENABLE_TEST_ENDPOINTS=true` lets any logged-in user change stock - set it to `false` and change seeds before exposing anything real.

## 3. Cloud browsers (BrowserStack / LambdaTest)
```bash
export CLOUD_USERNAME=xxx CLOUD_ACCESS_KEY=yyy
TEST_ENV=qa npm run test:browserstack      # or npm run test:lambdatest
```
* The app must be reachable from the internet (Option A/B) - `localhost` is not.
* Login is done once locally in the `setup` project; the saved session is reused in the cloud browsers.
* `CLOUD_WORKERS` (default 2) should match your plan's parallel sessions. Edit the OS/browser matrix in `src/config/cloud.ts`.
* API / DB / Kafka / trace tests run on the runner (no cloud browser needed).

## 4. Jenkins
1. Plugins: Docker Pipeline, HTML Publisher, JUnit, Credentials Binding, Timestamper. Agent: Linux with Docker + compose v2.
2. Create a **Pipeline from SCM** job (script path `Jenkinsfile`).
3. Credentials as needed: `browserstack-creds`, `lambdatest-creds` (user/password), `qa-secrets-env` (secret file with `DB_URL=` / `KAFKA_*` lines).
4. **Build with Parameters**
   * `TEST_ENV=local`: boots the full stack on the agent, runs tests in the Playwright container, tears it down (logs archived).
   * `TEST_ENV=qa`: tests your deployed stack (`BASE_URL` override available); combine with `EXECUTION=browserstack|lambdatest` for cloud browsers.
5. Output: JUnit trend, "Playwright Report", traces/videos/screenshots, `stack.log`. Nightly cron is in the Jenkinsfile.

Typical CI/CD: push -> redeploy VM (`update.sh`) -> Jenkins `TEST_ENV=qa SUITE=smoke`.

## 5. Push to GitHub
```bash
git init -b main && git add . && git commit -m "feat: playwright framework + event-driven demo shop"
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```
Never commit secrets: use `.env.secrets` (git-ignored) locally and Jenkins credentials in CI.

## 6. OpenTelemetry + Jaeger (optional)
The built-in trace collector can mirror every span to any OTLP backend. Locally:
```bash
npm run stack:up:tracing          # adds Jaeger, sets OTLP_ENDPOINT for trace-service
echo "JAEGER_URL=http://localhost:16686" >> .env.secrets
npx playwright test --project=integration tests/integration/jaeger.spec.ts
```
Open http://localhost:16686 and search by service (`order-service`, ...). The trace id is derived from the correlation id
(`sha256(correlationId)[0:32]`, also returned as `otelTraceId` by `/api/traces/{id}`), so tests can find the same journey in Jaeger.
The spec cross-checks both systems and skips itself when `JAEGER_URL` is not set. On the VM, add `--profile tracing` and `OTLP_ENDPOINT=http://jaeger:4318` to `.env`.

## 7. GitHub Actions (optional)
* `ci.yml` - every PR/branch: typecheck, backend syntax check, compose validation, then boots the **entire stack on the runner** and runs the local suites.
* `deploy.yml` - push to `main`: SSH to the VM and run `deploy/update.sh`, then run `@smoke` tests against the live URL.
  Add repository secrets `VM_HOST`, `VM_USER`, `VM_SSH_KEY`, `BASE_URL` (and optionally `QA_SECRETS_ENV` for DB/Kafka checks).

## Project layout
```
backend/          SUT: shared/ (Kafka, DB, tracing), services/<name>/index.js + schema.sql
docker-compose.yml  infra profile (Kafka KRaft + Postgres), services, optional Kafka UI
deploy/           vm-bootstrap.sh, update.sh
env/              .env.local / .env.qa (non-secret)
src/config        env loader, cloud capabilities, stack warm-up (global-setup)
src/pages         page objects         src/api   typed API clients (+ trace client)
src/db            DB access            src/kafka KafkaProbe (real event assertions)
src/fixtures      wires everything into Playwright fixtures
src/utils         test data + span-sequence matchers (FLOWS = expected event choreography)
tests/            ui, e2e, api, integration, db
Jenkinsfile  Dockerfile  playwright.config.ts
.github/workflows  ci.yml, deploy.yml
```

## Known simplifications (say so in interviews)
* No transactional outbox: a crash between DB commit and Kafka publish can strand an order as PENDING.
* Failed messages are retried 3x then skipped (no DLQ topic because of the 5-topic free-tier limit).
* Trace ordering uses wall-clock timestamps; on multi-host deployments clock skew could reorder spans (OpenTelemetry + Jaeger is the next step).
* Kafka/Postgres run as single nodes.
