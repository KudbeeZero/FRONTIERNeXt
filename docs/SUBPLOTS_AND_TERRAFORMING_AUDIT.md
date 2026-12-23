# Subplots and terraforming audit

Date: 2026-12-19. Branch: `feat/living-territory` (working tree, including other tasks' uncommitted edits to server routes and globe rendering, so line numbers may shift).

"Subplot" in this document is what the code calls a **sub-parcel**. A **plot** (or parcel) is one of the 21,000 globe tiles.

**How to read the evidence tags**

| Tag | Meaning |
|---|---|
| **[Read]** | Verified by reading the code. |
| **[Test]** | Verified by an existing unit test (see section 3). |
| **[Probe]** | Verified by a throwaway script (not in the repo) that called the real functions in memory. |
| **[NV]** | Not verified. Nothing here was checked against the running game or a real database. |

Claims with no tag in a table are **[Read]**.

**Warning:** section 0 describes holes that are not fixed. Check who can see this repository before committing or sharing this file.

## 0. Fix these first

| # | Severity | Problem | Evidence |
|---|---|---|---|
| 1 | Critical | **A player can act as another player on sub-parcel attack and listing routes.** The ownership guard checks only the first identity field it finds, in the order `playerId`, `attackerId`, `sellerId`, `buyerId`. Sending your own `playerId` plus a victim's `sellerId`, `buyerId` or `attackerId` passes the check, and the route then uses the victim's id. These routes have no second check. | [guard](../artifacts/frontier-al/server/routes.ts#L659), [attack route](../artifacts/frontier-al/server/routes.ts#L3946), [listing routes](../artifacts/frontier-al/server/routes.ts#L3994) [Read] |
| 2 | Critical | **A listing price can be negative.** Neither route nor storage validates it (a schema for this exists and is unused). Buying a negative listing moves ASCEND from seller to buyer, and the seller's balance is never checked, so two accounts can create ASCEND. | [route](../artifacts/frontier-al/server/routes.ts#L3994), [create](../artifacts/frontier-al/server/storage/db.ts#L3003), [buy](../artifacts/frontier-al/server/storage/db.ts#L3055), [unused schema](../artifacts/frontier-al/shared/schema.ts#L1040) [Read] |
| 3 | Critical | **Sub-parcel attacks take unlimited, free troops.** The server applies no upper limit and charges nothing for troops. 1,000,000 troops beat a fully defended cell at zero resource cost. | [route](../artifacts/frontier-al/server/routes.ts#L3946), [resolver](../artifacts/frontier-al/server/engine/battle/resolve.ts#L55) [Probe] |
| 4 | Critical | **Terraform accepts any text as a biome.** A made-up biome is stored; mining that plot then throws. The plot panel and the Living Territory map look up the same table, so they should fail too. | [schema](../artifacts/frontier-al/shared/schema.ts#L598), [storage](../artifacts/frontier-al/server/storage/db.ts#L2884) [Probe: stored, mining throws]; [panel](../artifacts/frontier-al/client/src/components/game/LandSheet.tsx#L113), [map](../artifacts/frontier-al/shared/territory.ts#L55) [Read] |
| 5 | Critical | **`boost_resources` has no upper limit.** A flat 15 ASCEND can set the yield multiplier to 1,000,000,001. Mining is then limited only by plot storage capacity. API only; no button. | [storage](../artifacts/frontier-al/server/storage/db.ts#L2930) [Probe] |

## 1. Subplot system

### 1.1 What exists

| Question | Answer |
|---|---|
| Count per territory | 0 until the owner subdivides, then exactly 9 (3×3). [Constants](../artifacts/frontier-al/shared/schema.ts#L867) |
| Generation | 9 rows written at once on "Subdivide". No procedural content: every cell is identical apart from its index. [buildSubParcelRows](../artifacts/frontier-al/server/storage/game-rules.ts#L435) |
| Numbering | `subIndex` 0–8, row by row. UI shows 1–9. Centre is index 4 (UI "#5"). |
| Ids | Random UUID per cell; `parentPlotId` is the plot number. |
| Who can subdivide | The human owner, after holding the plot 4 hours, with no active battle. AI factions never. [rules](../artifacts/frontier-al/server/storage/game-rules.ts#L400) |
| Initial ownership | Subdivider gets the centre cell free; the other 8 are unowned and **any** player may buy them. |
| Independent resources | **No.** A cell stores no iron, fuel, crystal or ASCEND. `resourceYieldFraction` (1/9) is stored and never used. |
| Independent combat | Yes: cells can be attacked and change owner one at a time. |

Note: winning a whole-plot battle pillages and damages a plot but does **not** change its owner ([resolution](../artifacts/frontier-al/server/storage/db.ts#L2066)). Sub-parcel attacks and listings are therefore the only way ownership moves between players after a purchase.

### 1.2 Prices and money flow

All movement is in the database ledger. No ASCEND moves on chain in any sub-parcel action.

| Action | Cost | Where it goes |
|---|---|---|
| Subdivide | Free | — |
| Buy an unowned cell | `LAND_PURCHASE_ALGO × 50`, clamped 10–100 ASCEND, fixed at subdivision. Testing mode (default): **10** for every biome. Production mode: desert 10, plains/swamp 15, tundra 20, forest 25, mountain 40, volcanic 50, water 75. [price](../artifacts/frontier-al/server/storage/game-rules.ts#L425) | 30% treasury, 20% faction, 30% centre-cell owner, 20% burned. [split](../artifacts/frontier-al/server/storage/db.ts#L2557) |
| Build a facility | electricity 15; blockchain node, data centre, AI lab 60/135/240; comm terminal 75/160/270 ASCEND, × biome multiplier. [costs](../artifacts/frontier-al/shared/schema.ts#L877) | Burned |
| Build defense | iron/fuel base × level × biome multiplier. [costs](../artifacts/frontier-al/shared/schema.ts#L886) | Spent |
| Set archetype | Free, changeable any time | — |
| Player-to-player sale | Seller's price | 100% to seller, no fee |
| Attack | Iron/fuel/crystal the attacker chooses (may be 0); commander locked 12 h if used | Spent |

Two things differ from what the code comments say:

- The 20% "faction" share always goes to the treasury. It depends on `capturedFromFaction`, which no code writes. **[Read]**
- In testing mode a sub-parcel facility costs **3–5×** the whole-plot one (electricity 15 vs 5, blockchain node 60 vs 15), not "≈50%". [test costs](../artifacts/frontier-al/shared/economy-config.ts#L173)

Each build also sends a zero-value on-chain note from the admin wallet that includes the `playerId` ([upgrades.ts](../artifacts/frontier-al/server/services/chain/upgrades.ts#L28)).

### 1.3 Rendering, selection and camera

| Question | Answer |
|---|---|
| Rendering | Two instanced meshes of flat squares drawn above the plot, no depth test. [SubParcelOverlay](../artifacts/frontier-al/client/src/components/game/globe/GlobeParcels.tsx#L529) |
| Colour | Archetype colour if set; otherwise unowned blue, yours green, enemy red. With an archetype set, you cannot tell owners apart. The plot tile underneath turns dark blue and loses its owner colour. |
| Visibility | Only when camera distance < 5.2. Start is 7.6; selecting a plot flies to **5.6**, so the grid is still hidden until the player zooms once more. Range is 3.6–12. [LOD](../artifacts/frontier-al/client/src/lib/globe/globeConstants.ts#L90), [fly distance](../artifacts/frontier-al/client/src/lib/globe/globeConstants.ts#L73), [limits](../artifacts/frontier-al/client/src/components/game/PlanetGlobe.tsx#L199) |
| Size | The 3×3 grid is about 0.116 units wide; neighbouring plots are about 0.045 apart. The grid covers its neighbours. **[Probe]** |
| Selectable on the globe | **No.** Cells have no pointer handlers. A click on an outer cell reaches the plot picker underneath and should select a neighbouring plot. **[Read, NV in browser]** |
| Selectable in UI | Yes, in a table in the plot panel (Buy / Manage) and a 3×3 picker in the attack panel. |
| Camera transition into subplot mode | **There is no subplot mode.** The only movement is the normal fly-to on plot selection. [camera](../artifacts/frontier-al/client/src/hooks/useGlobeCamera.ts#L24) |
| Mobile | Same table inside the bottom sheet (Plot card → Manage Plot). No separate mobile design. |

UI entry points (all mounted): [SubParcelGrid](../artifacts/frontier-al/client/src/components/game/land/SubParcelGrid.tsx#L24) and [upgrade panel](../artifacts/frontier-al/client/src/components/game/land/SubParcelUpgradePanel.tsx#L12) inside [LandSheet](../artifacts/frontier-al/client/src/components/game/LandSheet.tsx#L367); attack picker in [CommanderPanel](../artifacts/frontier-al/client/src/components/game/CommanderPanel.tsx#L663); marketplace in the Trade panel's "Parcels" tab ([TradeStation](../artifacts/frontier-al/client/src/components/game/TradeStation.tsx#L385)); a read-only mini grid in the mobile [ParcelHUD](../artifacts/frontier-al/client/src/components/game/globe/GlobeHUD.tsx#L315).

### 1.4 Customization, and what actually does something

Players can set an archetype, build improvements and list a cell for sale. They cannot name, recolour or lay out a cell, or choose where inside it something goes.

| Choice | Real effect |
|---|---|
| Turret, shield generator, fortress | +5 defense power per level in sub-parcel battles. [battle input](../artifacts/frontier-al/server/storage/db.ts#L2823) |
| Electricity | Only unlocks other facilities |
| Blockchain node, data centre, AI lab, comm terminal | **None.** No income or yield is computed from cells. [accrual uses plot only](../artifacts/frontier-al/server/storage/game-rules.ts#L175) |
| Storage depot, radar | **None** |
| Archetype `resource` / `trade` / `fortress` / `energy` | Only restricts what can be built. Max 3 of one kind per plot. Changing it does not remove earlier buildings. |
| Fortress level, energy alignment | **None.** Stored and displayed only. |
| "+X% faction" bonus | **None.** The server reads `player.factionId`, which does not exist (the field is `playerFactionId`), so it is always 0; nothing consumes it anyway. [bug](../artifacts/frontier-al/server/storage/db.ts#L2733) |
| "+50% Yield" badge for owning all 9 | **False.** No code applies the bonus. [badge](../artifacts/frontier-al/client/src/components/game/land/SubParcelGrid.tsx#L121) |

`comm_terminal` has a price but no button in the sub-parcel panel.

### 1.5 Persistence

| Item | Detail |
|---|---|
| Tables | [`sub_parcels`](../artifacts/frontier-al/server/db-schema.ts#L471): id, parent_plot_id, sub_index, owner_id, owner_type, improvements (jsonb), resource_yield_fraction, purchase_price_frontier, acquired_at, active_battle_id (never set), created_at, archetype, archetype_level, energy_alignment. [`sub_parcel_listings`](../artifacts/frontier-al/server/db-schema.ts#L506): seller, price, status, buyer, timestamps. |
| Migrations | **None of the SQL migrations creates either table.** They exist only via `db:push` from the schema file. |
| Constraints | No unique index on (parent_plot_id, sub_index), no foreign keys, although a comment says the pair must be unique. Subdivide is not a transaction, so two simultaneous requests could create 18 rows. **[Read, NV]** |
| Reload/restart | Stored in Postgres, so they should survive both. **[NV]** |
| In-memory mode | Sub-parcels are unsupported without a database ([mem.ts](../artifacts/frontier-al/server/storage/mem.ts#L1562)). |
| Client state | World state carries owner ids (and archetypes) per subdivided plot; details come from `GET /api/plots/:plotId/sub-parcels` (public). |

### 1.6 Other incomplete or broken behaviour

| Severity | Problem |
|---|---|
| High | A cell can be listed only once, ever: the duplicate check ignores listing status, so a cancelled or sold cell can never be relisted. [check](../artifacts/frontier-al/server/storage/db.ts#L3010) |
| High | If a listed cell is captured, the listing stays "open", buying it fails, and the new owner cannot list it. |
| Medium | The 4-hour hold is measured from the last ASCEND claim, so claiming restarts it. `capturedAt` is never written. [rule](../artifacts/frontier-al/server/storage/game-rules.ts#L412) |
| Medium | `attackerParcelId` is required but never checked: no ownership, range or adjacency rule, and no attack cooldown. |
| Medium | Any archetype string is accepted; a later build on that cell then throws. **[Probe]** |
| Medium | The server broadcasts `sub_parcel_*` messages that no client code handles, and queries never go stale, so other players' changes can be invisible until reload. [query defaults](../artifacts/frontier-al/client/src/lib/queryClient.ts#L104) |
| Low | The overlay has room for 500 subdivided plots (4,500 squares). Behaviour beyond that is **[NV]**. |
| Low | Admin game reset deletes cells but not listings. [reset](../artifacts/frontier-al/server/routes.ts#L3090) |
| Unused | [Facility catalog](../artifacts/frontier-al/shared/subplotArchitecture.ts) (6 types, upgrade trees; marked `catalog_only`), [combatProfile](../artifacts/frontier-al/shared/combatProfile.ts) sub-plot fields (always null), [energyGrid](../artifacts/frontier-al/shared/energyGrid.ts), and `computeGridPowerDependency`. None affects play. |

### 1.7 Relation to Living Territory

[Living Territory](../artifacts/frontier-al/shared/territory.ts) ([routes](../artifacts/frontier-al/server/territory/routes.ts), registered at [routes.ts](../artifacts/frontier-al/server/routes.ts#L4492); UI `TerritoryPanel` is mounted) builds **per plot** and knows nothing about cells. One plot now has three separate building stores:

| Store | Scope | Positions | Currency | Effect |
|---|---|---|---|---|
| `parcels.improvements` (plot panel) | Plot | None | ASCEND or iron/fuel | ASCEND income, defense |
| `sub_parcels.improvements` | Cell | None | ASCEND or iron/fuel | Cell defense only |
| `territory_bases` (Living Territory) | Plot, one of each type | None | iron, fuel, crystal, food, research | Production; drawn on the globe |

A player who owns only a cell gets no Living Territory base. Territory production ignores cells, the yield multiplier and both improvement lists; it does follow the plot's biome.

## 2. Terraforming

### 2.1 Inventory

| Layer | Files |
|---|---|
| Live UI | Terraform panel in [LandSheet](../artifacts/frontier-al/client/src/components/game/LandSheet.tsx#L486) (owned plots only). The only player-facing control. |
| API | [`POST /api/plots/:plotId/terraform`](../artifacts/frontier-al/server/routes.ts#L3696), [`GET …/terraform-advice`](../artifacts/frontier-al/server/routes.ts#L3718), [`GET /nft/metadata/:plotId`](../artifacts/frontier-al/server/routes.ts#L951) |
| Services | [db.ts terraformParcel](../artifacts/frontier-al/server/storage/db.ts#L2884), [mem.ts](../artifacts/frontier-al/server/storage/mem.ts#L1603), [advisor](../artifacts/frontier-al/server/engine/narrative/advisor.ts) (rule-based; calls an external AI model if a key is configured) |
| DB fields on `parcels` | biome, yield_multiplier, hazard_level, stability, terraform_status, terraformed_at, terraform_level, terraform_type, metadata_version, visual_state_revision ([schema](../artifacts/frontier-al/server/db-schema.ts#L295)). [Migration 0002](../artifacts/frontier-al/migrations/0002_terraform_state.sql) adds the six tracking fields; **no SQL migration adds `hazard_level` or `stability`**. |
| Teaching | [Academy course](../artifacts/frontier-al/shared/university/curriculum.ts#L474) |
| Tests | [terraform.spec](../artifacts/frontier-al/server/storage/terraform.spec.ts), [terraform-storage-smoke](../artifacts/frontier-al/client/tests/terraform-storage-smoke.spec.ts) (both in-memory), [advisor.spec](../artifacts/frontier-al/server/engine/narrative/advisor.spec.ts), [spend.db.spec](../artifacts/frontier-al/server/storage/spend.db.spec.ts) (needs a database; not run) |
| **Dead code** | [client/src/terraforming.ts](../artifacts/frontier-al/client/src/terraforming.ts) and [parcelSystem.ts](../artifacts/frontier-al/client/src/parcelSystem.ts) are imported only by their three tests. Their rules differ from the server (they forbid ice→forest and use other costs). Those tests say nothing about the game. |

### 2.2 Actions

| Action | Cost (ASCEND) | Effect | In UI |
|---|---|---|---|
| `convert_biome` | 20 | New biome, stability −5 | Yes: desert, forest, plains, tundra ("ice"), volcanic ("toxic") |
| `reduce_hazard` | 10 | Hazard −amount (0–100) | No |
| `increase_stability` | 10 | Stability +amount (0–100) | No |
| `boost_resources` | 15 | Yield multiplier +amount (unbounded) | No |
| `corrupt_land` | 8 | Hazard +amount, stability −amount; plains becomes volcanic | No. **Own plot only** |

Source: [costs](../artifacts/frontier-al/shared/schema.ts#L613), [logic](../artifacts/frontier-al/server/storage/db.ts#L2915). Cost does not depend on the amount.

**Restrictions:** ownership and balance. No cooldown, limit, unlock, battle check or NFT-custody check. **Progression:** `terraformLevel` counts actions and unlocks nothing. Status is `degraded` when hazard > 60 or stability < 30, otherwise `active`.

### 2.3 What changes visually

| Where | Changes? |
|---|---|
| Plot panel: colour strip, biome badge, yield figures, "Lvl N" badge, last action, hazard, stability, success banner | Yes |
| NFT metadata and its biome image (cached 1 hour; needs `PUBLIC_BASE_URL`) | Yes |
| **The globe** | **No.** The planet is one static painted texture ([GlobeTerrain](../artifacts/frontier-al/client/src/components/game/globe/GlobeTerrain.tsx)); tile colours show ownership, not biome; `visualStateRevision` is read by no renderer. |

### 2.4 What affects gameplay

| Stat | Consumer |
|---|---|
| biome | Mining yields ([db.ts](../artifacts/frontier-al/server/storage/db.ts#L815)) and rare-mineral drops; defense in plot and cell battles ([resolve.ts](../artifacts/frontier-al/server/engine/battle/resolve.ts#L55)); Living Territory rates ([terrainOf](../artifacts/frontier-al/shared/territory.ts#L55)); cell build price multipliers; AI ignores water plots; the panel hides Attack on water |
| yieldMultiplier | Plot mining only. Also changed by plot upgrades, data centres, orbital events (clamped 0.1–3.0) and sabotage cleanup (caps at 2.0), so a high boost can be silently cut. [cleanup](../artifacts/frontier-al/server/util/debuffCleanup.ts#L52) |
| hazardLevel | **Nothing.** Only sets status, feeds the advisor, shows in panel and metadata. |
| stability | **Nothing**, same as hazard. |
| terraformStatus, Level, Type, terraformedAt, metadataVersion | Display and metadata only |
| visualStateRevision | Metadata only |

Because hazard rises only through `corrupt_land` on your own plot, a plot can only be degraded by its owner.

**Persistence:** all fields are written to `parcels` in one transaction, so they should survive reload and restart **[NV]**. The green "before → after" banner is browser-only and disappears.

### 2.5 Other problems

- The advisor recommends **mountain** for defense; the UI cannot select mountain, so the recommendation cannot be applied.
- The Academy says degraded land underperforms and that you can corrupt an enemy's plot. Neither is true.
- The panel labels any yield multiplier "orbital", including a paid boost ([line](../artifacts/frontier-al/client/src/components/game/LandSheet.tsx#L288)).
- Two defense tables exist. Live battles use [`BIOME_DEFENSE_MOD`](../artifacts/frontier-al/server/engine/battle/tuning.ts#L32); in-memory mode uses [`biomeBonuses.defenseMod`](../artifacts/frontier-al/shared/schema.ts#L123), which disagrees (volcanic 1.3 vs 0.8).

### 2.6 Existing terrain generation

| Algorithm | What it does |
|---|---|
| Plot positions | Fibonacci sphere, 21,000 points, polar caps above 75° skipped. Written twice and must match: [server](../artifacts/frontier-al/server/sphereUtils.ts#L21), [client](../artifacts/frontier-al/client/src/lib/globe/globeUtils.ts#L24). |
| Biome | [biomeFromLatitude](../artifacts/frontier-al/server/storage/game-rules.ts#L58): latitude band plus a hash of the plot number. Set once at seeding. |
| Planet art | Static PNG, unrelated to plot biomes. |
| Height, relief, rivers | **No elevation data** on server or client. The uncommitted [planet shader](../artifacts/frontier-al/client/src/components/game/globe/GlobeTerrain.tsx) fakes shading from the painted image and adds colour grain close up; the sphere stays smooth. |

## 3. Tests run for this audit

| Set | Result |
|---|---|
| `terraform.spec`, `archetype.spec`, `subplotArchitecture.spec`, `territory.spec`, `territory/service.spec`, `advisor.spec` | 6 files, 68 tests passed |
| `terraforming.spec`, `parcelSystem.spec`, `terraform-client-smoke`, `terraform-storage-smoke` | 4 files, 31 tests passed (three of these files test dead code) |
| Database tests | Not run |

No existing test covers subdivide, cell purchase split, cell attack limits, listings, the overlay or terraforming through the real database (only a balance-locking test, not run).

## Visual evidence

Captured 2026-12-19 on the local stack with a disposable test player (plot #18033), before this branch's new globe rendering was built.

### Planetary view

The player's plot is one small marker.

![Planetary view](subplot-audit/desktop-01-planet.jpg)

### Selected territory

The plot card. The camera stops high above the plot.

![Selected territory](subplot-audit/desktop-02-selected-territory.jpg)

### Subdivided plot right after selection

No 3×3 grid: the fly-to stops just outside the distance where it is drawn.

![Subdivided plot right after selection](subplot-audit/desktop-07a-grid-hidden-after-selection.jpg)

### Full subplot layout

The only place to see all nine cells is this table in the plot sheet.

![Full subplot layout](subplot-audit/desktop-04-subplot-layout-table.jpg)

### After buying a second cell

Bought cells show as owned in the table.

![After buying a second cell](subplot-audit/desktop-05-after-buying-a-cell.jpg)

### One subplot selected

Archetype, facility, defense and sale controls for a single cell.

![One subplot selected](subplot-audit/desktop-06-single-subplot-controls.jpg)

### Closest zoom

The grid on the globe: blue unowned, green owned. It is wider than the plot and cannot be clicked.

![Closest zoom](subplot-audit/desktop-07c-closest-zoom.jpg)

### Existing buildings

A finished Headquarters is not recognisable on the old globe.

![Existing buildings](subplot-audit/desktop-12-existing-building.jpg)

### Terraforming controls

Advisor and biome buttons.

![Terraforming controls](subplot-audit/desktop-08-terraform-controls.jpg)

### Before terraforming

Desert plot.

![Before terraforming](subplot-audit/desktop-09-before-terraform.jpg)

### After terraforming

The panels read Forest and the banner confirms it.

![After terraforming](subplot-audit/desktop-10-after-terraform.jpg)

### Globe after terraforming

The planet's surface does not change.

![Globe after terraforming](subplot-audit/desktop-11-globe-after-terraform.jpg)

### Mobile

The card shows a read-only 3×3 grid. Pressing Develop did nothing.

![Mobile](subplot-audit/mobile-02b-develop-does-nothing.jpg)

Video of the desktop session: `artifacts/frontier-al/.local/screenshots/audit/subplot-walkthrough-desktop.mp4` (not in the repository).

Two layout problems found while recording:

- On desktop the Base window covered the left half of the plot sheet, hiding the subplot table.
- On mobile the plot card's Develop button had no action (`onBuild` was empty in `GameLayout.tsx`).

Both are fixed on this branch after these captures.

## 4. Next-generation assessment

Constraints: 21,000 plots; three.js through React Three Fiber; weak integrated GPUs; world state was 14.8 MB and is moving to delta sync ([stateSync.ts](../artifacts/frontier-al/shared/stateSync.ts)). So: **detail is drawn for one focused territory only, and loaded on demand, never added to world state.**

Sizes: S = days; M = 1–2 weeks; L = 3–6 weeks; XL = longer. These are rough engineering judgments, not measurements. Rows are in recommended order.

| Order · Feature | Reuse | Required changes | Size and reason | Performance | Database |
|---|---|---|---|---|---|
| 1 · Orbital-to-surface camera | Fly-to, OrbitControls, plot picking | Territory view with its own local scene and camera; fade between them | **L**: camera stops 1.6 units above a radius-2 globe and a plot is 0.045 wide, so it needs a different scale and clip planes | Hide the globe while inside: should cost less than today | None |
| 2 · Individual building placement | 9 cells, ownership checks, Territory build timers, [GlobeBases](../artifacts/frontier-al/client/src/components/game/globe/GlobeBases.tsx) shapes | Position = (plot, subIndex, slot); click a cell; server validation | **M**: rules exist, only position and selection are new | Instance by building type | New placement table |
| 3 · Animated construction | `construction {startedAt, completesAt}` | Drive scaffold/rise animation from server times | **S**: data already there | Negligible for one territory | None |
| 4 · Terraforming visible from orbit | Instanced plot tiles, `visualStateRevision`, delta sync (biome already a tracked field) | Tint or decal for terraformed plots only; add biome to the repaint fingerprint | **S**: one attribute on existing instances | Negligible; no extra draw calls if done as tile colour | None |
| 5 · AI Commander geological surveys | [Commander engine](../artifacts/frontier-al/server/commander/engine.ts), terraform advisor, terrain profile | A survey command reporting real stats, later deposits; keep rule-based by default (no paid service) | **S** for today's data, **M** with deposits | None on client | Survey record |
| 6 · Adjacency bonuses | 3×3 grid gives neighbours for free; unused energy-grid and facility catalogs | Pure scoring function, server-applied; show it in the preview | **M**: balance work more than code | None | None if computed |
| 7 · Interactive development previews | Shared pure rules (`costOf`, `ratesPerMinute`) run on the client | Ghost building, before/after rates, terraform preview | **M** | One ghost object | None |
| 8 · Persistent territory evolution | `game_events`, terraform counters, building levels | Per-territory history and visual stages | **M**: needs history that is kept, not just current values | Load on demand | History table or event index by plot |
| 9 · Detailed procedural 3D terrain | Plot number as seed, biome, biome colours | Deterministic heightfield per territory with a shared noise function | **L**: nothing exists today | Budget about 64×64 vertices, baked once; no full-planet terrain | None (seed from plot number) |
| 10 · Forests and vegetation | Biome, terrain from row 9 | Seeded instanced scatter | **M** | Cap instance count; a low setting turns it off | Only player changes |
| 11 · Roads and transport | Cell grid, adjacency | Edges between cells and buildings; ribbon meshes; connection bonus | **M–L**: drawing is easy, rules and upkeep are not | Low | Edge list per plot |
| 12 · Underground resources | `richness`, rare-mineral drop rates, survey (row 5) | Seeded hidden deposits computed **on the server with a secret**, revealed by survey | **M** | None | Discovered deposits, extraction state |
| 13 · Water and irrigation | Farm fertility in `terrainOf` | Water sources, channels, fertility change | **L**: new simulation rule plus visuals | One cheap water shader; no fluid simulation | Water features per cell |
| 14 · Elevation sculpting | Heightfield from row 9 | Coarse height edits per cell vertex, server limits, cost | **L**: must stay consistent with buildings and roads | Rebuild one mesh per edit | Compact height diff plus revision |
| 15 · Excavation | Rows 12 and 14 | Timed dig job that lowers height and yields resources | **M** after those two | Same as sculpting | Dig jobs |
| 16 · Environmental simulation | `hazardLevel`, `stability` (currently unused) | Server tick or lazy settle like Territory's `settle`; define real effects | **XL**: touches the whole economy and must scale to 21,000 plots | Never tick all plots; settle on read | Last-settled time and state |

## 5. Proposed upgrade architecture

**Kept unchanged:** plot ids and numbering, the 3×3 cell count, `subIndex` 0–8, cell UUIDs, every ownership row, and the renderer (three.js / React Three Fiber). No existing row is rewritten or deleted.

**Why a separate local scene is proposed (not a new renderer):** at globe scale the whole 3×3 grid is larger than a plot, the camera cannot go near the surface, and cells draw over neighbours. Enlarging cells on the globe cannot fix all three. A local scene inside the same app and renderer can.

| Layer | Proposal |
|---|---|
| Globe (orbit) | As today, plus a small marker for subdivided/terraformed plots. Drop the 3×3 squares from the globe once the territory view replaces them. |
| Territory view | New: one focused plot, 9 cells as clickable ground areas, buildings, later terrain. Same view on mobile, with cells as large touch targets. |
| Read model | `GET /api/territory/detail/:plotId` merges the three building stores and terraform fields **read-only**. Nothing is migrated to start. |
| Writes | Stay under `/api/actions` or `/api/plots`, each with a per-route ownership check and schema validation. |
| New tables (additive) | `territory_structures` (plot, sub_index, slot, type, level) and `territory_terrain` (plot, edits, revision). Keyed by (plot, sub_index), so they work with or without subdivision. |
| Terrain | `generate(plotId, biome) + saved edits`. Only edits are stored. |
| Sync | World state keeps only tiny summaries; detail is fetched per plot and invalidated by a websocket message the client actually handles. |

**Phases**

1. **Repair (no redesign):** section 0; reject bad archetypes and biomes; relist and stale-listing bugs; SQL migrations for cells, listings, hazard and stability (`IF NOT EXISTS`); check for duplicate cells, then add the unique index; remove or implement the false labels.
2. **Read-only territory view** with camera transition, showing existing data.
3. **Act in the view:** select a cell, buy, build, place, preview.
4. **Terrain and environment** (rows 9–16), one at a time.

Before phase 1 on any real deployment: back up, then audit listings for negative prices, biomes outside the eight valid values, and unusual yield multipliers. Whether any of this has happened is **[NV]**.

## 6. Decisions the owner needs to make

1. Fix section 0 now, before any redesign? (Recommended: yes.)
2. Should cells earn anything? If so, what; if not, stop selling facilities that do nothing.
3. What to give players who already paid for no-effect facilities.
4. Which building system is the future one (plot improvements, cell improvements, or Living Territory), and do the others stay?
5. Is it intended that winning a plot battle never transfers the plot?
6. Should cell attacks require adjacency, cost per troop and a cooldown?
7. Should the 4-hour hold run from purchase instead of the last claim?
8. Should hazard and stability do something, or be hidden until they do?
9. Which biomes may a player convert to (five today, or also mountain, swamp, water)? Water makes a plot largely ignored by AI and hides the Attack button.
10. Are the current testing-mode cell prices and costs what you want?
11. Approve a separate territory view (same renderer), keeping 3×3?
