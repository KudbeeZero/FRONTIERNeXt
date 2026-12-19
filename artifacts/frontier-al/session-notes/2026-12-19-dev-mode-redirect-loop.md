# 2026-12-19 — Dev-mode reload loop

- Branch `fix/dev-mode-redirect-loop`. Faction picker could not be passed: `GameLayout` redirected to `/`, itself.
- Gate: check clean, test:server 719 (26 skipped), test 545; local browser run reached the game.
- Also found: `/landing` crashes when `/api/economics` returns 503. Next units in the baton.
