# Playwright automation framework

UI, API, database, Kafka and distributed-tracing tests for the shop application.
This repository contains **tests only**. The application lives in **dipesh111/shop-app** (dev team) and is tested wherever it is deployed.

| Layer | Tooling |
|---|---|
| Test framework | Playwright Test (TypeScript), Page Object Model, custom fixtures |
| API / DB / events | Typed API clients, `pg`, `kafkajs` probe, Jaeger API |
| Reporting | Allure 3, Playwright HTML, JUnit |
| Pipelines | GitHub Actions, Jenkins |
| Cloud browsers | BrowserStack / LambdaTest over CDP (optional) |

## Quick start

```
npm ci
npx playwright install chromium
```

Point it at an environment (`env/.env.qa` has `BASE_URL`) and run:

```
$env:TEST_ENV="qa"                  # PowerShell;  export TEST_ENV=qa  on Linux/macOS
npm run test:smoke                  # @smoke tests
npx playwright test --project=setup --project=chromium --project=api --project=integration
npm run allure:generate ; npm run allure:open
```

Running the app on your own machine? Start it from the shop-app repo, then use `TEST_ENV=local` (`env/.env.local`).

## URLs the tests need

| What | Variable | Where it comes from |
|---|---|---|
| UI + API | `BASE_URL` | Public: `http://<vm-ip>:8080` |
| Database | `DB_URL` | Not public: SSH tunnel, `postgres://shop:shop@localhost:15432/shop` |
| Kafka | `KAFKA_BROKERS` | Not public: SSH tunnel, `localhost:29092` |
| Jaeger | `JAEGER_URL` | Not public: SSH tunnel, `http://localhost:16686` |

Tests that need `DB_URL`, `KAFKA_BROKERS` or `JAEGER_URL` skip themselves when the variable is missing.
Put your own values in `.env.secrets` (git-ignored). Open the tunnel with:

```
ssh -i <key> -N -L 15432:localhost:5432 -L 29092:localhost:29092 -L 16686:localhost:16686 ubuntu@<vm-ip>
```

## Pipelines

| Pipeline | Trigger | Notes |
|---|---|---|
| GitHub Actions `ci.yml` | every push / PR to this repo, nightly, manual | Opens the SSH tunnel, runs the full suite against the deployed system |
| shop-app `deploy.yml` | dev merges to main | Redeploys, then checks out **this** repo and runs smoke tests |
| shop-app `ci.yml` | dev opens a PR | Boots a throwaway stack, checks out this repo and runs everything |
| Jenkins | Build with Parameters / nightly | `TEST_ENV=qa`, suite, browser, optional cloud browsers |

Secrets for `ci.yml`: `BASE_URL`, `VM_HOST`, `VM_USER`, `VM_SSH_KEY`.

## Docs

- `docs/TEST_CASES.md`: all test cases (regenerate with `npm run docs:cases`)
- `docs/ARCHITECTURE.md`: system and framework diagrams
