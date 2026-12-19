# HANDOFF — the baton (concise)

> Single source of truth for "what's next." Full prior history:
> [docs/HANDOFF_LOG.md](./HANDOFF_LOG.md). Protocol: [docs/SESSION_PROTOCOL.md](./SESSION_PROTOCOL.md).
> One agent now runs the whole loop end-to-end via **/ship** — no inter-chat wait, no manual audit handoff.

## Current baton
- **Unit:** globe surface + hidden globe controls — branch `fix/globe-surface`, PR open. **Merge only after the owner approves the new look.**
- **🔴 OWNER ACTION: ROTATE the exposed GitHub token (from PR #278).** Token in git history is compromised.
- **🔴 OWNER ACTION: pay the overdue Fly.io invoice** (https://fly.io/dashboard/kudbee/billing). Org is suspended for non-payment: the 2026-12-19 deploy of `e16ab28` failed and `frontiernext.fly.dev` did not respond. PR #280 (`HALT_DB=true`) was auto-deployed 2026-07-22, so the API stays 503 after restore until `HALT_DB` is turned off.

## LAST RESULT
- Plot tiles were rendering black (`vertexColors` on a plane with no colour data) and the planet texture was not converted back from linear colour. Both fixed; unclaimed plots are now small dots so the map art shows.
- Settings, zoom, compass, legend and event notices sat under the desktop side panels; they are now in the gap between them.
- Checked in headless software WebGL at 1366x650 only. Owned-by-you tiles not seen (dev player owns none).
- #282-#285 merged before this (client specs in CI, reload loop, battle planner, desktop menus).

## NEXT
1. Owner decides on the globe look, then merge.
2. Plot dot colours (biome data) do not appear to match the painted continents. A duplicate small plot card sits behind the right panel. `GlobeAtmosphere` and `GlobeSpaceProps` are never imported.
3. From an owner-supplied report, **unverified**: no WebGL context-loss recovery (no handler found); weapon damage never settles; broken image paths; missing weapon/faction art.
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
