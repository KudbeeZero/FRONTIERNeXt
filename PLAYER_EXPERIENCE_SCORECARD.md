# PLAYER EXPERIENCE SCORECARD — FRONTIER

**Reviewer:** Kilo (independent gameplay reviewer / QA)
**Date:** 2026-12-24
**Build reviewed:** local stack (localhost:5100), TS7 main, post-#330
**Evidence base:** code review (client + server), API sampling (localhost:5100), read-only DB state (25 players, 21,000 parcels, 10 bases, 1 commander NFT, 81 battles), roadmap/handoff docs, skills

## Method
- No source modifications, no worktrees, no new prototypes, no financial/production transactions.
- LocalNet only; owner's civilization preserved (read-only).
- Browser testing via Invoke-WebRequest (no Playwright available); UI evidence from component code + API.

## Phase 1 — Complete player journey (implemented / missing / proposed)

| Step | Status | Notes |
|---|---|---|
| First-time entry | Implemented | Landing page (`landing.tsx`, `/landing`) → `/game`; IntroCinematic on first load; FactionSelectGate forces faction choice before play. |
| Faction selection | Implemented | `FactionPanel.tsx`, `/api/factions`, `/api/factions/:name/join`. 4 AI factions (NEXUS-7, KRONOS, VANGUARD, SPECTRE). Member counts currently 0–1 (low population). |
| Personal Commander naming | Implemented | `GamerTagModal.tsx`, `/api/actions/set-name`; `CommanderPanel`, `CommanderCombatRecord`. 1 commander NFT minted on-chain (asset 1074). |
| Starter territory | Implemented | `starter_claimed_at` in `territory_players`; `land`/`territory` components; parcels from 21,000-plot planet. |
| Construction | Implemented | `territory_bases` (10 bases), buildings HQ/mine/farm/power_plant; construction timers (`startedAt`/`completesAt`); upgrade endpoints. |
| Mining & collection | Implemented | `mineResources`, `/api/actions/mine`, `/api/actions/collect`; mining cooldowns, storage capacity; `territory_bases.stock`. |
| Upgrades | Implemented | `/api/actions/upgrade`, building levels; upgrade costs from resources. |
| Inventory | Implemented | `InventoryPanel.tsx`, `loot_box_inventory` (73 items), items/resources tracked. |
| NFT Officers | Implemented (partial) | Commander NFT minted; `CommanderPanel`, `armory`, `/api/nft/commander-price/:tier`, retry/deliver endpoints. Weapon NFTs exist but no opt-in/delivery UI (roadmap M2-5). |
| Battle preparation | Implemented | `BattlePlanner.tsx`, `BattleTargetSelector`, `/api/battle/forecast`, `/api/actions/attack`, `special-attack`. |
| Defense | Implemented (partial) | `deploy-defense` endpoint, `deploy-drone`, `BattleWatchModal`. Defense building placement present. |
| AI interactions | Implemented | `CommTerminal.tsx`, `AiFactionLog.tsx`, `TacticalTerminal.tsx`, `GameTerminal.tsx`; 4 AI factions with behaviors (expansionist/defensive); 8,089 game_events. |
| Returning-player experience | Partial | `last_seen_at` tracked (1 active: OwnerTest, 19 collections). No personalized notifications or "welcome back" briefing found. |

## Phase 2 — Feature quality scores (1–10)

| Feature | Func | Visual | Ease | Depth | Pers | Mobile | Perf | Replay | Integ | Sat | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Faction selection | 8 | 7 | 7 | 6 | 5 | 6 | 8 | 7 | 8 | 7 | Clean gate; 4 factions with lore. Low member counts (population). |
| Commander / naming | 8 | 7 | 6 | 7 | 7 | 6 | 8 | 7 | 7 | 7 | Naming via GamerTagModal; commander DNA/archetype system rich. |
| Starter territory | 7 | 8 | 6 | 5 | 4 | 6 | 7 | 6 | 7 | 6 | Starter claim flow; one-time; limited guidance. |
| Construction | 8 | 7 | 6 | 7 | 4 | 6 | 7 | 7 | 8 | 7 | HQ/mine/farm/power; timers; upgrade paths. |
| Mining & collection | 8 | 7 | 6 | 6 | 4 | 6 | 7 | 6 | 8 | 6 | Cooldowns, capacity, collection; potential UI friction (countdown sync). |
| Upgrades | 7 | 7 | 6 | 7 | 4 | 6 | 8 | 7 | 7 | 6 | Building levels; resource-gated. |
| Inventory | 7 | 6 | 6 | 5 | 5 | 6 | 8 | 6 | 7 | 6 | 73 loot boxes in DB; panel exists. |
| NFT Officers | 6 | 7 | 5 | 7 | 8 | 5 | 7 | 7 | 6 | 6 | Commander NFT minted; weapon NFTs lack opt-in/delivery UI. |
| Battle prep / forecast | 8 | 7 | 6 | 8 | 5 | 6 | 7 | 8 | 8 | 7 | Forecast endpoint; battle planner; weapon loadouts. |
| Defense | 6 | 6 | 5 | 6 | 4 | 5 | 7 | 6 | 6 | 5 | Deploy-defense endpoint exists; limited UI depth. |
| AI interactions | 7 | 6 | 6 | 6 | 5 | 6 | 7 | 7 | 7 | 6 | CommTerminal, AiFactionLog; 4 behaviors. |
| Economy / resources | 8 | 7 | 6 | 7 | 4 | 6 | 8 | 7 | 8 | 7 | Iron/fuel/crystal/frontier; verified via DB. |
| Globe / visuals | 8 | 8 | 6 | 5 | 5 | 6 | 6 | 7 | 8 | 7 | 21,000 parcels, instanced rendering; mobile zoom needs care. |
| Returning player | 4 | 5 | 4 | 3 | 3 | 5 | 8 | 4 | 5 | 4 | `last_seen_at` tracked but no personalized briefing/notification. |
| Mobile experience | 5 | 6 | 5 | 4 | 3 | 5 | 6 | 5 | 5 | 5 | Floating panels, 390×844 target; friction in navigation. |

## Phase 3 — Two-minute mobile experience
- Loading: app shell loads quickly (Vite dev), but initial data fetches (slim-state, parcels) add latency.
- Navigation: bottom-sheet (`MobilePlotSheet`) exists; floating panels can overlap; main action (mine/collect) reachable but requires 2–3 taps.
- Commander briefing: no dedicated "what happened while away" summary.
- Collection: `/api/actions/collect` one-tap; cooldown visible.
- Construction: build requires selecting plot + type; not one-tap.
- Defensive decisions: not surfaced prominently on mobile.
- Verdict: A motivated player can complete 1–2 meaningful actions in 2 minutes on mobile; not 3+ without friction.

## Phase 4 — Personal Reality Engine (opportunities)
- Personal Commander memory: Commander has DNA/XP/level but no persistent narrative memory of battles/events.
- Officer knowledge vaults: not implemented; NFT Officers are identity-only (zero on-chain stats).
- Obsidian-style relationships: not implemented; potential for plot/faction/commander graph.
- Personalized intelligence: `TacticalTerminal`/`CommTerminal` exist but are rule-based, not personalized.
- Civilization history: `game_events` (8,089) + `orbital_events` (144) exist; no player-facing history view.
- Dynamic objectives: `ObjectiveHud` exists; needs richer dynamic generation.
- Returning-player notifications: not implemented.
- Cinematic planetary storytelling: `IntroCinematic`, `OrbitalEventToast`, `GlobeEventOverlays` exist; battle replay (8 phases) exists.

## Phase 5 — Gameplay balance (independently verified)
- Resources: AI factions accumulate (NEXUS-7: 12,144 iron; SPECTRE: 9,619 iron, 9,724 fuel). Real players start at 200/150/50 — large asymmetry; AI dominates territory (NEXUS-7 935, SPECTRE 1026 captured).
- Combat: 81 battles, 79 replays; NEXUS-7 80 wins / 0 losses. Free players (OwnerTest) 0 wins / 80 losses. Free-player competitiveness is a concern.
- Upgrade benefits: building levels present; benefits verified via code (TROOPS_POWER_FACTOR=10, etc.) but not playtested live.
- Rare minerals/loot: 73 loot boxes in inventory; distribution not verified live.
- AI fairness: NEXUS-7/SPECTRE capture territory aggressively; KRONOS/VANGUARD passive. Asymmetry may be by design (behaviors) but feels unbalanced.
- NFT Officer advantages: Commander NFT is identity-only (zero on-chain stats) per design; gameplay progression is earned. No pay-to-win advantage verified.
- Recovery after defeat: no explicit recovery mechanic observed beyond re-mining; manual retry of failed mints exists.

## Top issues (see GAMEPLAY_DEFECT_REGISTER.csv)
Broken/misleading: faction member counts low, AI dominance, no returning-player briefing, weapon NFT delivery UI missing, mobile friction, no personalized notifications.

## Overall
PLAY: Partial — core loop (mine/build/collect) works; battle/defense underdeveloped for free players.
SEE: Good — globe and panels visually strong; mobile needs polish.
RELIABILITY: Good — DB integrity, durable mints, TS7 typecheck green.
FRESHNESS: Moderate — 8,089 game events, active AI factions, but returning-player experience thin.
