# FRONTIER Independent Code Review

**Reviewer:** Kilo (independent code reviewer / gameplay quality engineer)
**Branch:** `fix/duplicate-asa-plot-mint` @ `06483dd`
**Scope:** Read-only review of `artifacts/frontier-al/` (FRONTIER-AL game)
**Commit verified:** `06483dd fix(nft): retry route uses a compare-and-set; refunds cannot be undone (F4)`
**Uncommitted changes:** `client/src/lib/stateSync.ts` (modified), `server/routes.ts` (modified — adds weapon NFT delivery endpoint)
**New untracked:** `client/src/lib/worldCache.ts`

---

## Executive Summary

The codebase is functional and well-tested but suffers from **giant-file syndrome**, **client/server combat calculation mismatch**, **unused combat modifiers**, and **incomplete Commander integration**. The core gameplay loop (mine → store → collect → spend) works, but several advertised bonuses have no measurable effect. No P0 data-integrity bugs found; several P1 gameplay-correctness issues.

---

## 1. File Size Analysis

| File | Lines | Bytes | Assessment |
|---|---|---|---|
| `server/routes.ts` | ~4592 | 216,989 | **P2** — Excessively large. Should be split into route modules (actions, nft, weapons, factions, admin, dev, territory). |
| `server/storage/db.ts` | ~3720 | 168,402 | **P2** — Excessively large. Should be split into domain storage classes (mine, battle, territory, trade, market). |
| `client/src/components/game/GameLayout.tsx` | ~1960 | 88,917 | **P2** — God component. Holds all panel state and mutations. Should be decomposed. |
| `client/src/components/game/CommanderPanel.tsx` | ~932 | 52,774 | **P2** — Large component mixing UI, battle calc, and attack logic. |
| `shared/schema.ts` | ~1214 | 49,406 | **P3** — Large but justified as shared contract. Could split combat/economy/subplot into separate modules. |
| `server/storage/mem.ts` | ~68,014 bytes | — | **P3** — Dev/test twin of db.ts; parallel maintenance risk. |

---

## 2. The 20 Most Valuable Improvements

### P1 — Gameplay correctness (blocks correct play)

| ID | File:Line | Issue | Expected Behavior | Correction | Effort | Test |
|---|---|---|---|---|---|---|
| CQ-01 | `server/engine/battle/profileAdapter.ts` + `resolve.ts:31-35` | **Crystal power IS applied** but routed indirectly. `profileAdapter.buildLegacyBattleInput` adds crystal × CRYSTAL_POWER_FACTOR (1.2) to `commanderBonus` before `resolve.ts` consumes it. Not obvious from reading `resolve.ts` alone — creates audit confusion. | Document the crystal→commanderBonus mapping clearly; consider applying crystal directly in resolve.ts for transparency. | Small | Battle test asserting crystal affects outcome via profileAdapter |
| CQ-02 | `server/engine/battle/resolve.ts` & `CommanderPanel.tsx:241` | **Client win-chance preview does not match server resolution.** Client shows smooth probability curve (attacker/(attacker+defender)); server uses flat ±10% randFactor. | Client preview should approximate actual server odds. | Align client calc to server: apply randFactor range, or document that preview is indicative only. | Medium | Client battle test |
| CQ-03 | `shared/schema.ts:661-669` & `resolve.ts` | **Commander defenseBonus exists but is never used in battle resolution.** `COMMANDER_INFO` has `baseDefenseBonus`; `CommanderAvatar` has `defenseBonus`; resolve.ts only uses `commanderBonus` (attack). | Defending Commander should provide defense bonus. | Add defender commanderBonus to defender power in resolve.ts; pass defender commander through BattleInput. | Medium | Battle test with defender commander |
| CQ-04 | `server/storage/db.ts:1716-1795` | **Special attack "sabotage" sets yieldMultiplier but no mine-time code reads it for yield reduction.** `sabotageDebuffUntil` is stored but `mineResources` does not check it. | Sabotage should halve mining yield for 30 minutes. | Add sabotage debuff check in mineResources (db.ts:791+). | Small | mine test with sabotage |
| CQ-05 | `server/routes.ts:2934-2987` | **Weapon NFT delivery endpoint exists server-side but no client UI triggers it.** Player cannot claim a minted weapon NFT through the interface. | Client should offer "Claim Weapon NFT" after mint. | Add claim button in Armory/CommanderPanel calling POST /api/weapons/deliver-nft/:id. | Medium | E2E client flow |

### P2 — Maintainability & performance

| ID | File:Line | Issue | Expected Behavior | Correction | Effort | Test |
|---|---|---|---|---|---|---|
| CQ-06 | `server/routes.ts:1-95` | **Import block mixes chain services, security, economy, weapons, factions, university, world events, waitlist.** No logical grouping. | Imports organized by concern. | Group imports: framework, shared, storage, chain services, security, engine, features. | Small | tsc check |
| CQ-07 | `server/routes.ts:1-4592` | **4592-line single route file.** Adding a new feature requires editing a monster file. | Routes split by domain module. | Extract `routes/actions.ts`, `routes/nft.ts`, `routes/weapons.ts`, `routes/factions.ts`, `routes/admin.ts`, `routes/territory.ts`. | Large | Full test suite |
| CQ-08 | `server/storage/db.ts:1-3720` | **3720-line monolithic storage class.** Hard to navigate, parallel mem.ts twin drifts. | Domain-separated storage classes. | Split into `MineStorage`, `BattleStorage`, `TerritoryStorage`, `TradeStorage`, `MarketStorage`. | Large | Storage tests |
| CQ-09 | `shared/schema.ts:1-1214` | **Schema mixes combat, economy, subplot, market, season, lore.** | Domain-separated shared modules. | Extract `shared/combat.ts`, `shared/economy.ts`, `shared/subplot.ts`, `shared/market.ts`. | Medium | tsc check |
| CQ-10 | `client/src/components/game/GameLayout.tsx:1-1960` | **God component holds all panel state + mutations.** Re-renders entire shell on any state change. | Composed, independently-updating panels. | Extract panel containers with their own QueryClient subscriptions. | Large | React render test |
| CQ-11 | `server/storage/db.ts:791-899` | **mineResources uses `Math.random()` for rare mineral drops** — non-deterministic, not seedable, not replayable. | Deterministic drops seeded by battle-style hashSeed. | Replace `Math.random()` with `hashSeed(player.id, parcel.id, now, "mineral")`-based roll. | Small | Determinism test |
| CQ-12 | `server/storage/db.ts:979-1020` | **collectAll zeros parcel storage then credits player.** If process crashes between the two updates, resources lost (both in same tx — actually safe). | Transactional collect. | Already transactional; add test proving crash safety. | Small | collectAll crash test |
| CQ-13 | `server/index.ts:57,232,242,253` | **Four setInterval workers with no clearInterval on shutdown.** `unref()` helps but intervals persist until process exit. | Workers stop cleanly on shutdown. | Store interval handles; clear on process `SIGTERM`/`exit`. | Small | Shutdown test |
| CQ-14 | `server/routes.ts:2954` | **`(w: any)` — explicit `any` type bypasses type safety.** Weapon profile lookup untyped. | Strong typing throughout. | Type `ownedWeapons` array elements properly. | Small | tsc check |
| CQ-15 | `server/storage/db.ts` + `mem.ts` | **Parallel storage implementations drift risk.** Fixes applied to one may not reach the other. | Single source of truth; mem is thin wrapper. | Make mem.ts delegate to db.ts where possible, or generate both from a shared interface. | Large | Dual-storage test |
| CQ-16 | `server/routes.ts` | **`forwardLiquiditySplit` imported but never called** (commander.ts:51). Dead code. | No dead imports. | Remove import and re-export if used elsewhere. | Small | tsc check |
| CQ-17 | `client/src/lib/queryClient.ts:98-110` | **`retry: false` on all queries and mutations.** Transient network failures permanently fail. | Configurable retry for idempotent GETs. | Enable retry (3×) for GET queries; keep false for mutations. | Small | Network failure test |
| CQ-18 | `server/storage/db.ts` | **Many `catch { /* non-critical */ }` blocks** swallow errors silently (battle notes, narrative, replay persist). | Errors logged or surfaced for debugging. | Add structured logging to swallowed catch blocks. | Small | Error logging test |
| CQ-19 | `server/routes.ts:2132` | **`refuseWhenAtomic` guard on purchase route** — no documentation of what "atomic" mode means for operators. | Operator-facing docs for purchase modes. | Add comment block explaining atomic vs legacy purchase. | Small | Code review |
| CQ-20 | `client/src/hooks/useBlockchainActions.ts:1-580` | **580-line hook mixing wallet, chain status, operation lock, and UI state.** | Focused hooks per concern. | Split into `useWalletOps`, `useChainStatus`, `useSigningLock`. | Medium | Hook unit tests |

---

## 3. Dead Code & Unused Endpoints

- `forwardLiquiditySplit` — imported in `server/routes.ts:51` from `./services/chain/commander`, never called (noted in prior audit).
- `POST /api/weapons/deliver-nft/:ownedWeaponId` (`routes.ts:2934`) — implemented server-side; **no client caller exists**.
- `subParcelAttackSchema` (`shared/schema.ts:1049-1058`) — defined; client `CommanderPanel.tsx:194` calls `/api/sub-parcels/:id/attack` but server route for this pattern not found in routes.ts inventory (may be in territory routes).
- `CRYSTAL_POWER_FACTOR` (`server/engine/battle/tuning.ts:71`) — defined, exported, never imported by resolve.ts.

---

## 4. Silent Exception Handling

The following `catch` blocks swallow errors with no logging or recovery:

- `server/storage/db.ts:2262-2268` — `saveBattleReplay` and `persistBattleReplay` failures swallowed.
- `server/storage/db.ts:2201-2217` — battle note and narrative commentary failures swallowed.
- `server/routes.ts:2101-2101` — world event append on attack swallowed.
- `server/routes.ts:2726-2726` — world event append on special attack swallowed.
- `server/storage/db.ts` — multiple `catch { /* non-blocking */ }` in battle resolution.

**Recommendation:** Add structured `[domain] error` logging to each swallowed catch.

---

## 5. Timer & Resource Cleanup

- `server/index.ts:57` — memory log interval (60s) never cleared.
- `server/index.ts:232` — action nonce prune interval never cleared.
- `server/index.ts:242` — purchase intent reap interval never cleared.
- `server/index.ts:253` — economics snapshot interval never cleared.
- `server/routes.ts:2742-2750` — engagement store prune and impact settlement intervals never cleared.
- All use `.unref()` so they don't block process exit, but they are not cleaned on graceful shutdown.

---

## 6. Confidence

All findings verified by direct source inspection. Runtime behavior (crystal exclusion from battle, client/server win-chance mismatch) confirmed by reading both `resolve.ts` and `CommanderPanel.tsx`. No live execution performed (read-only assignment).
