# HANDOFF — the baton (concise)

> Single source of truth for "what's next." Full prior history:
> [docs/HANDOFF_LOG.md](./HANDOFF_LOG.md). Protocol: [docs/SESSION_PROTOCOL.md](./SESSION_PROTOCOL.md).
> One agent now runs the whole loop end-to-end via **/ship** — no inter-chat wait, no manual audit handoff.

## Current baton
- **Unit:** faction and weapon NFT pictures — branch `fix/missing-images` (squash-merged once checks pass).
- **🔴 OWNER ACTION: ROTATE the exposed GitHub token (from PR #278).** Token in git history is compromised.
- **🔴 OWNER ACTION: pay the overdue Fly.io invoice** (https://fly.io/dashboard/kudbee/billing). Org is suspended for non-payment: the 2026-12-19 deploy of `e16ab28` failed and `frontiernext.fly.dev` did not respond. PR #280 (`HALT_DB=true`) was auto-deployed 2026-07-22, so the API stays 503 after restore until `HALT_DB` is turned off.

## LAST RESULT
- Faction and weapon NFT records now lead to real pictures (weapon icons are placeholders). Checked on a local server, not on production.
- War Room timers use server time, Help links to `/admin`, and the page has a loading screen. Checked in a local browser, not on production.
- A kill now counts only when the missile takes influence from another owner's plot. Checked with real Postgres on a local server, not on production.
- A kill and its badges now count when the missile lands, not at launch (roadmap M2-2). Checked with real Postgres on a local server, not on production.
- Unclaimed plot dots are one colour; biome colours contradicted the painted map. Checked in a local browser, not on production.
- #292: each weapon now waits out its catalog reload time between shots. Checked with real Postgres in a local browser, not on production.
- #291: a missile hit now pops up a message for the plot's owner (also for hits made while away). Checked with real Postgres in a local browser, not on production.
- #290: the hidden plot card is fixed: desktop keeps one card (now with "Weapon Strike", up on any right-menu tab); on phones the mission banner no longer covers it. Checked in a local browser, not on production.
- #289: missiles now damage the target on arrival: `damage/20` influence less defense, floor 20, other owners only. Verified by test and by a real shot on a local server (100 → 77, once). Not on production.
- #288 (healing ran only during battles), #287, #286, #282-#285 merged before it.

## NEXT
0. Roadmap: month 1 is merged; month 2 still has on-chain sub-plots/upgrades (M2-4) and a weapon-NFT button (M2-5).
1. Owner to decide whether biomes should follow the painted map (affects yields and defence). `GlobeAtmosphere` and `GlobeSpaceProps` are never imported.
2. `frontierprotocol.app/faction/<name>` returns the web page, not the record (only `/nft/metadata/*` is proxied to the server). Check which domain the faction ASAs point at before changing it.
- Weapon follow-ups (not asked for yet): owner to decide whether a hit plot should get a protection window (reload alone does not stop one being held at the floor); in-flight shots are lost on restart; `feat/combat-convergence` in the roadmap.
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
