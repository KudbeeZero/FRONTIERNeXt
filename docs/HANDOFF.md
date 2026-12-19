# HANDOFF — the baton (concise)

> Single source of truth for "what's next." Full prior history:
> [docs/HANDOFF_LOG.md](./HANDOFF_LOG.md). Protocol: [docs/SESSION_PROTOCOL.md](./SESSION_PROTOCOL.md).
> One agent now runs the whole loop end-to-end via **/ship** — no inter-chat wait, no manual audit handoff.

## Current baton
- **Unit:** Run the client specs in CI — PR #282, branch `chore/client-tests-in-ci` (squash-merged once CI is green).
  - `vitest.config.ts` now includes `client/src` and `client/tests` `*.{test,spec}.{ts,tsx}` + `@assets` alias. Client suite went from 2 files / 17 tests to 80 / 544.
  - Fixed the one stale spec (`battle-planner-page.spec.tsx`): mocks the wallet hook, asserts the loading state.
  - Gate: `check` clean; `test:server` 719 passed / 26 skipped (coverage gate passed); `test` 544.
- **🔴 OWNER ACTION: ROTATE the exposed GitHub token (from PR #278).** Token in git history is compromised.
- **🔴 OWNER ACTION: pay the overdue Fly.io invoice** (https://fly.io/dashboard/kudbee/billing). Org is suspended for non-payment: the 2026-12-19 deploy of `e16ab28` failed and `frontiernext.fly.dev` did not respond. PR #280 (`HALT_DB=true`) was auto-deployed 2026-07-22, so the API stays 503 after restore until `HALT_DB` is turned off.

## LAST RESULT
- CI config unit above. It exposed a live bug (below): `/battle-planner` never renders the planner.

## NEXT
- **Fix `/battle-planner`:** `pages/battle-planner.tsx` calls `useCurrentPlayer()` with no wallet address, so `player` is always null and a connected user sees "Connect your wallet". Pass `useWallet().address`, like `pages/armory.tsx`. Failing-first test: render with a connected wallet + matching player, expect `data-testid="battle-planner"`.
- Then planner saved-plans list, or faction economy / treasury / equity foundation. Owner approval required before any sub-plot combat application-code PR.
- Owner-only: reconfigure ASCEND ASA `764083761` on-chain URL (signed by ASA manager).

## 🛑 HARD RULES / off-limits (absolute)
- No funds/ASA/transfer code toward mainnet without **`/mainnet-gate` PASS + `algo-auditor` PASS** (both required).
- **Don't merge `wip/atomic-purchase`**; nothing in `ops/kestra/` may point at mainnet.
- Don't reintroduce mock/demo data into plot/HUD surfaces (they are live, server-driven).
- Don't change globe/combat/canvas behavior outside a scoped, audited unit.
- **Standing mainnet-gate item:** `VITE_DEV_MODE` + `DEV_LOGIN_ENABLED` ship `'true'` in prod `fly.toml` — deliberate for TestNet; M3-4 is the exit path.
- **Do NOT unify `mem.ts`/`db.ts`** game methods (combat/economy divergence risk).
- Pre-deploy: migrations `0000`–`0016` applied; `VITE_TEST_GLOBE` reads `false`; keep `SESSION_SECRET` stable.
- **Standing owner directive:** proceed without asking when approval is a foregone conclusion; still one-PR-at-a-time and HARD RULES remain absolute.
- One open PR at a time; never commit to `main` directly; never over-claim — say "untested" when untested.
