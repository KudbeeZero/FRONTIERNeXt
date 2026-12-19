# 2026-12-19 — Client specs now run in CI

- Branch `chore/client-tests-in-ci`. `vitest.config.ts` includes `client/tests` and `*.spec.*`; client suite 17 → 544 tests.
- One stale page spec fixed. Gate: check clean, test:server 719 (26 skipped), test 544.
- Found: `/battle-planner` never renders (`useCurrentPlayer()` without a wallet address). Next unit.
- Windows note: the workspace excludes win32 native binaries, so tests do not run from a plain install on Windows.
