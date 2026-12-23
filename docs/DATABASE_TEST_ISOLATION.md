# Database isolation for automated tests

## Why

On 2026-12-21 test runs connected to a hosted database because a `DATABASE_URL` in the
shell enabled the DB integration specs. Those specs `DROP TABLE` and `CREATE TABLE`
at startup, so the hosted tables were replaced. See `docs/incidents/2026-12-21-hosted-db-test-runs.md`.

## Rules (enforced before any connection)

Implemented in `artifacts/frontier-al/server/testing/testEnvGuard.ts` and applied by
`server/testing/vitestSetup.ts`, which vitest runs before any spec file is imported.

1. **Hosted and non-local databases are refused.** A `DATABASE_URL` or
   `FRONTIER_TEST_DATABASE_URL` must be `postgres(ql)://` to `127.0.0.1`, `localhost` or `[::1]`.
   Any other host fails the run.
2. **Only disposable names are accepted.** `frontier_test_<suffix>`, or `<name>_test`
   (the CI service database is `lootbox_test`). `neondb`, `frontier` and `postgres` are refused.
3. **Explicit opt-in is required.** A database is used only with
   `FRONTIER_TEST_DB_CONFIRM=disposable`. Without it, a configured database fails the run.
4. **Both variables must agree.** `DATABASE_URL` and `FRONTIER_TEST_DATABASE_URL` naming
   different databases fails the run.
5. **Missing configuration fails safely.** With no database configured, `DATABASE_URL`
   is removed, and the DB specs skip. Nothing connects.
6. **Redis and Upstash are always removed** (`REDIS_URL`, `UPSTASH_REDIS_REST_URL`,
   `UPSTASH_REDIS_REST_TOKEN`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`). Tests cannot reach production Redis.
7. **`NODE_ENV=production` is refused.**
8. **The guard is pure.** `resolveTestDatabaseEnv` returns a new environment and does not change its input.

## Regression coverage

`server/testing/testEnvGuard.spec.ts` (18 tests) covers: hosted URLs rejected (including
a lookalike host); a local database without confirmation rejected; a wrong confirmation
value rejected; disagreeing variables rejected; a disposable local database accepted;
the CI `lootbox_test` form accepted; missing configuration skipped safely; Redis always
removed; production refused; the input not mutated.

The shared-development launcher's environment is covered separately
(`script/devNeonEnv.spec.ts`, 13 tests), including an inherited hosted `neondb` URL being dropped.

## CI

`.github/workflows/ci.yml` sets `FRONTIER_TEST_DB_CONFIRM: disposable` on the DB
integration step, which runs against the job's `localhost` Postgres service (`lootbox_test`).
The default server-test step has no database and skips the DB specs.

## Running DB integration tests locally

Use a disposable local database only, with the explicit opt-in:

```
FRONTIER_TEST_DATABASE_URL=postgresql://postgres:<local-password>@127.0.0.1:5544/frontier_test_<suffix>
FRONTIER_TEST_DB_CONFIRM=disposable
corepack pnpm test:server:db
```

Create the database on your own local server first. Never point these variables at a
shared, hosted or production database. The Windows user-level `DATABASE_URL` must not be
set on a machine that runs tests; the guard refuses a hosted value.
