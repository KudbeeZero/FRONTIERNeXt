# Dashboard integration inventory — 2026-12-23

What the prototypes in `FRONTIER_AUDIT_OUTPUT/` offer, compared with the real game on
`origin/main` (c1dae3d). Read-only survey; paths are under `artifacts/frontier-al/`.

Status: **LIVE** in game · **PARTIAL** (some of it exists) · **SIMULATED** (made-up numbers, no
server source) · **MISSING** · **KEEP OUT** (must not reach the player UI).

## Inventory

| Prototype | Capability | Status | Evidence / gap |
|---|---|---|---|
| Developer Studio | Lab hub, MCP catalogue, :5050 status | KEEP OUT | Dev tooling. The game's own DevPanel only loads when `/api/dev/tools/state` answers (never in production). |
| Genesis Lab v1 | Bloodlines, diploid genome, prestige | SIMULATED | Replaced by Genesis V2. Retire. |
| Commander Genesis V2 | Archetypes, 10-trait DNA, evolution, service history | MISSING on main | Implemented on local commits 3b2fc97..1fe9735 plus uncommitted work (genesis routes, `CommanderGenesisProfile`, `CommanderIdentityMark`, migration 0020). Preserved on `preserve/wip-109-20261223`. Field projections must stay labelled "Genesis preview". |
| Planetary Lab | Commander's six questions | PARTIAL | Server: `server/intelligence/routes.ts`. No client caller. |
| Planetary Lab | Camera tiers, descent, Escape | PARTIAL | `PlanetGlobe.tsx` planet view and Escape; `globe/GlobeCinematicCamera.tsx`. |
| Planetary Lab | Clouds, atmosphere, bases, orbital props | LIVE | `globe/GlobeClouds.tsx`, `GlobeAtmosphere.tsx`, `GlobeBases.tsx`, `GlobeSpaceProps.tsx`. |
| Planetary Lab | Day/night, weather | MISSING | Fixed lights. If added, label as visual only. |
| Planetary Lab | Terraform | LIVE | `/api/plots/:id/terraform` and `/terraform-advice`; LandSheet. |
| Planetary Lab | LIVE/SIM data badge | MISSING | Needed wherever a simulated figure appears. The FPS panel is dev only. |
| Combat Lab | Engine comparison, Monte Carlo | KEEP OUT | Balance tooling. Live engine: `server/engine/battle/resolve.ts`. |
| War Room prototype | 9-phase theatre, morale, pillage | PARTIAL | Replay `/api/battle/replay/:id`, `BattleWatchModal`, `BattleSequenceTimeline`. |
| Territory Lab | Biome yields, storage, cooldowns | LIVE | LandSheet, InventoryPanel. |
| Territory Lab | 3×3 subplots | LIVE | `/api/plots/:id/subdivide`, `land/SubParcelGrid.tsx`. |
| Territory Lab | Global storage caps | SIMULATED | No such server caps. Do not show. |
| Economy Lab | Supply, treasury, burn (read-only) | PARTIAL | `/api/economics`, `EconomicsPanel`. |
| Economy Lab | Gini, 100k projection, treasury health | KEEP OUT | Simulation only. |
| Economy Lab | Parcel stock vs base stock vs inventory | DEFECT | Two production economies (TerritoryPanel vs parcel storage). See the resource unit below. |
| AI Civilization Lab | Faction strategy, recent decisions | PARTIAL | `/api/factions`, `FactionPanel`. The activity log uses an admin-key route, so players cannot see it. Needs a public read model. |
| AI Civilization Lab | Diplomacy, faction commander DNA | MISSING / SIMULATED | Later. |
| Battle Command Lab (#315) | War Room sections | PARTIAL | `WarRoomPanel` on desktop, a different `BattlesPanel` on mobile. |
| Battle Command Lab | Attack planner and forecast | PARTIAL | `BattlePlanner` uses `lib/battlePlanner.ts` `projectWinChance`. `CommanderPanel.tsx:241` has a second, different formula. The lab's exact k/21 forecast is verified against the live resolver (#315). |
| Battle Command Lab | Incoming-threat alert | PARTIAL | Globe reticle only (`GlobeIncomingTelegraph`). No alert panel. |
| Battle Command Lab | Commander XP and W/L | LIVE | `/api/players/:id/commander-stats`, `CommanderCombatRecord`. |
| Battle Command Lab | After-action report, replay controls | PARTIAL | `BattleWatchModal` (respects reduced motion). |
| Battle Command Lab | Campaigns, rivalries, standing orders, notification preferences | MISSING | Later. |
| Secure Token Harness | Treasury, delegations, emergency stop | KEEP OUT | Never in the player UI. |

## Panel framework today

- `GameLayout.tsx` owns the layout. The desktop rails retract, and their open/closed state is saved (`lib/sidePanels.ts`, key `frontier.sidePanels`).
- A detachable, resizable widget canvas exists but is switched off. It is `dashboard/DashboardCanvas.tsx` with `useWidgetLayout`, saves to localStorage, and turns on with `?dashboard=1`.
- On mobile, `hud/HudShell.tsx` shows a dock and a MORE drawer. Each tab opens a full-screen panel.
- Several plot panels can be open at once: SelectedPlotPanel, LandSheet, TerritoryPanel and the terminal readout.
- Escape is handled only by the globe. No panel has back or Escape handling.
- `TopBar` supports a mobile resource strip, but GameLayout never passes it in.
- Reduced motion is respected per component (`usePrefersReducedMotion`). There is no global setting.

## Integration order and status

| # | Step | Status |
|---|---|---|
| 1 | Panel framework | **done locally:** Escape/back and one plot panel at a time (f29e6b0); detachable, movable, resizable windows with remembered layout and Restore (250971d); one card per plot on phones (2041432). Still to do: shared panel registry for the mobile and canvas copies, mobile bottom sheets. |
| 2 | Resources and Base Management | **done locally:** one upgrade rule, one place to buy (27cd1c7); one pending-ASCEND figure (8f4e82c); true rate labels (2be7384). Still to do: reconcile the territory base economy with parcel storage. |
| 3 | Commander Genesis | **done locally:** units A-E (ad7c39c), browser-safe catalog (6126a20). Same identity in HUD, terminal and briefing; seed stays server-side; trait modifiers dormant. |
| 4 | War Room | **done locally:** exact server forecast (1ce3bb6); target lists fixed (996d274); CTA overflow (2daf68a). Forecast equals the stored battle powers in a live launch. |
| 5 | Planetary overlays | pending |
| 6 | AI factions | **done locally:** spatial grid (9bfdb5c), expand/build/recover (df0dc61), expeditions so distant factions fight (febd25c). |

### Integration ledger (branch `integration/consolidated-20261223`, local only, not pushed)

| Commit | Unit | Tested | Browser (isolated :5100) |
|---|---|---|---|
| e031286 | DB spec runner uses a disposable database | DB specs 23/23 | n/a |
| 27cd1c7 | One upgrade rule; "Manage upgrades" | 10 mem + 4 Postgres + 1 client; failing-first | desktop ✔ |
| 8f4e82c | One pending-ASCEND figure | 3 server + 4 client; failing-first | desktop ✔ |
| f29e6b0 | Escape/back, one territory panel, mobile strip | 6 client | desktop ✔, phone ✔ |
| 2be7384 | Rate labels use the paid rate | 1 client; failing-first | desktop ✔ |
| aad5243 | Wallet-free entry recovers stale/expired/foreign sessions | 17 client | 10 entry scenarios ✔ |
| 10dd17e | Starter claim confirmation replaces the offer | 1 server | desktop + phone ✔ |
| f38eed5 | HMR socket uses the page host locally | 3 server | 0 page errors ✔ |
| 8198a46 | No chain balance lookup for the dev player | client | ✔ |
| 87ecf25 | Boot overlay removes itself once the game renders | ui-consistency spec | ✔ |
| 12f4e2f | Self-hosted fonts | 1 client | 0 Google requests ✔ |
| 5adb12d | Game socket answers only /ws | 1 server; root cause pinned | ✔ |
| 250971d | Detachable windows, remembered layout, Restore | 6 client | drag/resize/reload/restore ✔ |
| 653cec0 | Escape closes the terminal from its input | client | ✔ |
| 2041432 | One plot card on phones | client | ✔ |
| 9bfdb5c | AI spatial grid | ai-spatial spec | n/a |
| df0dc61 | AI expand/build/recover | ai-engine spec | n/a |
| 17ce2d4 | Commander answers from shared world state | session.world spec | ✔ |
| ad7c39c | Commander Genesis A-E | genesis specs (5/5 Postgres) | mint → doctrine → sealed ✔ |
| 6126a20 | node:crypto kept out of the browser | guard test | 0 page errors ✔ |
| 26b63b2 | Genesis Postgres spec skips without a DB | — | n/a |
| 1ce3bb6 | Exact server battle forecast | 7 server + 5 client + 13 component; failing-first | forecast 51.0 vs 15.0 = stored battle row ✔ |
| 996d274 | War Room target lists fed; rail no longer overflows | 2 client; failing-first | 13 rival targets ✔ |
| e361ffa | No chain-log queue for a wallet-free session | 3 client; failing-first | no "Chain Log Failed" ✔ |
| 2daf68a | Planner CTA truncates | 1 client | ✔ |
| febd25c | AI expeditions (never against humans) | 4 server; failing-first | live: SPECTRE→VANGUARD, KRONOS→SPECTRE within 4 min (0 AI battles in the hours before) |

Totals on the branch head (febd25c): tsc clean; client 119 files / 705 tests passed; server 123 files / 1077 passed, 58 skipped (DB specs skip without a database).
