# HANDOFF — the baton (concise)

> Single source of truth for "what's next." Full prior history:
> [docs/HANDOFF_LOG.md](./HANDOFF_LOG.md). Protocol: [docs/SESSION_PROTOCOL.md](./SESSION_PROTOCOL.md).
> One agent now runs the whole loop end-to-end via **/ship** — no inter-chat wait, no manual audit handoff.

## Current baton
- **Unit:** plot healing only ran when a battle resolved — branch `fix/passive-influence-repair` (squash-merged once checks pass).
- **🔴 OWNER ACTION: ROTATE the exposed GitHub token (from PR #278).** Token in git history is compromised.
- **🔴 OWNER ACTION: pay the overdue Fly.io invoice** (https://fly.io/dashboard/kudbee/billing). Org is suspended for non-payment: the 2026-12-19 deploy of `e16ab28` failed and `frontiernext.fly.dev` did not respond. PR #280 (`HALT_DB=true`) was auto-deployed 2026-07-22, so the API stays 503 after restore until `HALT_DB` is turned off.

## LAST RESULT
- Passive repair now runs on the game tick at the plot's rate (default 2/day, Bunker +5), player plots only. Old code also added all time since last activity on each pass. Verified by test and on a local Postgres; not on production.
- #287 (rebuild globe after lost 3D context), #286 (globe colours, owner approved), #282-#285 before it.

## NEXT
1. **Weapon damage settlement (M2-1), owner approved the plan:** apply on impact; target plot loses `damage/20` influence reduced by defense (min 1); floor 20 (never stops income); owned plots not owned by attacker (players and AI); intercepted = nothing; no ownership/funds change; resolver math untouched. Confirmed: `engagementStore.settle()` is called only by tests. Restart loses in-flight shots (accepted for now). AI plots do not passively heal (mining only).
2. Plot dot colours do not appear to match the painted continents. A duplicate small plot card sits behind the right panel. `GlobeAtmosphere` and `GlobeSpaceProps` are never imported. Owner report, **unverified**: broken image paths; missing weapon/faction art.
- Armory works but takes several seconds to load. Local dev notes: `pnpm dev` reload-loops (HMR socket); no Windows native binaries; `reusePort` fails on Windows.
- Then planner saved-plans list, or faction economy / treasury / equity foundation. Owner approval required before any sub-plot combat application-code PR.
- Owner-only: reconfigure ASCEND ASA `764083761` on-chain URL (signed by ASA manager). Root `CLAUDE.md` says the ASA id is `755818217`; confirm which is live first.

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
