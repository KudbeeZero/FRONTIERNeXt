# 2026-12-19 — Battle Planner page: origin/target wiring fix

- Branch `claude/relaxed-franklin-tqyz4z`. Found that `/battle-planner` used the origin parcel as the attack target. Added separate target state, one-shot draft hydration, and pure helpers (`lib/plannerPageState.ts`) with 7 tests.
- Checks: `check` clean; `test:server` 719 passed; `test` 17 passed.
- Risk: React wiring untested (no DOM harness). `client/tests/**` specs are not in any vitest include, so CI skips them.
- Next: add `client/tests/**/*.spec.*` to the client vitest include (with `@assets` alias) so existing planner specs run in CI; then planner saved-plans list or faction economy.
- Off-limits unchanged (see docs/HANDOFF.md).
