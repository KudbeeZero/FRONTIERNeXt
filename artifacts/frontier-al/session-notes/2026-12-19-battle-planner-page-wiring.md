# 2026-12-19 — Battle Planner page: origin/target wiring fix

- Branch `claude/relaxed-franklin-tqyz4z`. `/battle-planner` used the origin parcel as the attack target. Added separate target state, one-shot draft hydration, pure helpers (`lib/plannerPageState.ts`), 7 tests.
- Checks: `check` clean; `test:server` 719 passed; `test` 17 passed.
- Risk: React wiring untested (no DOM harness). `client/tests/**` specs are in no vitest include, so CI skips them.
- Next: include `client/tests/**/*.spec.*` in client vitest (+ `@assets` alias); then saved-plans list or faction economy.
