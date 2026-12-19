# HANDOFF — the baton (concise)

> Single source of truth for "what's next." Full prior history:
> [docs/HANDOFF_LOG.md](./HANDOFF_LOG.md). Protocol: [docs/SESSION_PROTOCOL.md](./SESSION_PROTOCOL.md).
> One agent now runs the whole loop end-to-end via **/ship** — no inter-chat wait, no manual audit handoff.

## Current baton
- **Unit:** Battle Planner page origin/target wiring fix — branch `claude/relaxed-franklin-tqyz4z` (PR below).
  - Bug: `/battle-planner` sent the ORIGIN parcel as `targetParcelId`. Now separate target state, owned parcels can't be targets, draft hydrates once. Helpers in `client/src/lib/plannerPageState.ts` (7 tests).
  - Gate: `check` clean; `test:server` 719; `test` 17. React wiring untested (no DOM harness).
- **🔴 OWNER ACTION: ROTATE the exposed GitHub token (from PR #278).** Token in git history is compromised.
- **🔴 OWNER ACTION: `fly deploy`** to activate `HALT_DB=true` (PR #280).

## LAST RESULT
- Planner page fix as above. Discovered `client/tests/**` specs are in no vitest include → CI never runs them.

## NEXT
- Add `client/tests/**/*.spec.*` to the client vitest include (+ `@assets` alias) so existing planner specs run in CI.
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
