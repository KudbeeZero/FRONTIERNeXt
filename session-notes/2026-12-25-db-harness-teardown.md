# 2026-12-25 — database test harness: teardown limit and temp-directory cleanup

## Problem

Two failures in the throwaway-database suite that are not test failures:

1. **Hook timeout.** `server/commander/memory.db.spec.ts` failed with `Hook timed out in 10000ms`
   at its `afterAll` (line 32) in `verify:full` on `c8f4d87` (AI-02 step 1 branch). No assertion
   failed. Every `*.db.spec.ts` drops its own database in `afterAll` with
   `DROP DATABASE ... WITH (FORCE)`, and none set a hook limit, so all ten ran on vitest's 10 s default.
   On a loaded machine the same suite took 47.6 s overall (lead's run on `246191c`).
2. **EPERM on cleanup.** `script/local/test-db.ts` calls `rmSync(root)` immediately after
   `postgres.stop()`. On Windows that threw
   `EPERM, Permission denied: 'C:\Users\...\Temp\frontier-testdb-CywQgN'`. The throw escapes the
   `finally`, `process.exit(code)` never runs, and the step fails even when every test passed
   (Kilo's run on the #302 merge reported 97/97 database tests passing, then this error).

## Change

- `vitest.server.config.ts`: `hookTimeout: 30_000`. Both the local runner and CI
  (`test:server:db`) use this config. Test bodies keep the 5 s default.
- `script/local/cleanup.ts` (new): `removeTempDir` calls rm with `maxRetries: 10, retryDelay: 250`
  (Node retries EBUSY, EMFILE, ENFILE, ENOTEMPTY and EPERM). If removal still fails it prints the
  path and the error and returns `false`; it does not throw.
- `script/local/test-db.ts`: uses `removeTempDir`.

## Evidence

- Failing first: `script/guards/dbHookTimeout.spec.ts` failed (`expected 10000 to be greater than or
  equal to 30000`); `script/local/cleanup.spec.ts` failed (module missing). After: 3/3 pass.
- Mutant: setting `maxRetries: 0, retryDelay: 0` fails `cleanup.spec.ts` (1 failed, 2 passed).
- Not shown here: that 30 s is always enough under every load. It is three times the default, and
  `beforeAll` in the same specs already allows 60 s.

## Not changed

No spec bodies, no production code, no migrations.
