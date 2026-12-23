# Simulated vs Real Frontier Territory Data — Comparison Report

## 1. Scope
Compares `FRONTIER_PLANETARY_LAB.html` (Phase 4 prototype, FRONTIER_AUDIT_OUTPUT/PROTOTYPES/) against the real Frontier `artifacts/frontier-al/` territory system (read-only inspection). Purpose: validate that the prototype's simulated territory model faithfully mirrors real Frontier data structures for integration into Claude's client.

## 2. Real Frontier Territory Data Model (from source)

### TerritoryOverview (`shared/territory.ts:347`)
| Field | Type | Notes |
|---|---|---|
| serverNow | number | server timestamp |
| inventory | Stock | player resource inventory |
| starterAvailable | boolean | starter parcel available flag |
| collections | number | collection counter |
| territories | TerritoryView[] | list of territories |
| advice | Advice | build advice |
| tutorial | TutorialStep[] | tutorial progress |

### TerritoryView (`shared/territory.ts:331`)
| Field | Type | Notes |
|---|---|---|
| parcelId | string | parcel unique id |
| plotId | number | integer plot identifier |
| lat | number | latitude |
| lng | number | longitude |
| terrain | Terrain | biome, richness, ore, fuel, crystal, fertility |
| influence | number | territory influence 0–100 |
| defenseLevel | number | base defense level |
| underAttack | boolean | active attack flag |
| base | BaseState | buildings + levels |
| rates | Stock | production rates |
| capacity | number | storage capacity |
| power | {supply, demand, efficiency} | power economics |
| advice | Advice | next-build advice |

### LandParcel (`shared/schema.ts:229`)
Extended parcel record with: id, plotId, lat, lng, biome, richness, ownerId, ownerType, defenseLevel, ironStored, fuelStored, crystalStored, storageCapacity, lastMineTs, activeBattleId, yieldMultiplier, improvements, purchasePriceAlgo, ascendAccumulated, ascendPerDay, influence, hazardLevel, stability, terraformStatus, terraformLevel, terraformType, isSubdivided, subParcelOwnerIds[9], subParcelArchetypes[9], metadataVersion, visualStateRevision, effectiveFaction.

### Biomes (8): desert, forest, ice, toxic, plains, mountain, ... (`schema.ts` BiomeType)
### World scale: 21,000 plots across 8 biomes (single rotating planet)
### Sub-parcel system: each plot can be subdivided into 9 sub-parcels (index 0–8)
### API: `GET /api/territory/{playerId}`, `GET /api/territory-map`, refetch interval 4s

## 3. Prototype Simulated Territory Model

### `state.simulation`
- `factions[]`: Aegis Dominion, Obsidian Syndicate, Verdant Concord (+2 more)
- `settlements[]`: lat/lon, wealth, power, faction
- `subplots[]`: 9 entries — index, building type, resources (iron/fuel/crystal), terraform level, owner
- `cameraMode`: deepspace/orbit/continental/territory/subplot/settlement
- `cameraPos`, `cameraTarget`, `cameraTransition` (smooth interpolation)
- `state.territory`: faction, factionIdx, lat, lon

### `state.selectedSubplot`, `state.terraformLevel`, `state.subplotView`, `state.battleDecision`, `state.battleOutcome`

## 4. Field-by-Field Mapping

| Prototype field | Real Frontier equivalent | Match fidelity | Notes |
|---|---|---|---|
| state.territory.faction/factionIdx | TerritoryView.territories[].base.faction (effectiveFaction) | Medium | Prototype uses faction names; real uses effectiveFaction string |
| state.territory.lat/lon | TerritoryView.lat/lng | High | Same WGS-style coordinates |
| state.subplots[i].building | LandParcel.buildings / base.buildings | Medium | Prototype uses building-type enum; real uses Buildings record + levels |
| state.subplots[i].resources | LandParcel.ironStored/fuelStored/crystalStored | High | Same resource trio |
| state.subplots[i].terraformLevel | LandParcel.terraformLevel | High | Same 0–N progression |
| state.selectedSubplot | LandParcel.subParcelOwnerIds / subParcelArchetypes | Medium | Prototype: single selected index; real: 9-element owner+archetype arrays |
| state.cameraMode | — | Low | View-mode concept; not in server schema |
| state.cameraTransition | — | Low | Client-only smooth interpolation |
| state.battleOutcome | battle-sequence.ts (VICTORY/DEFENSE HELD captions) | Medium | Real captions generated from plotId + biome + attackerName |

## 5. Structural Gaps (prototype → real integration)

1. **No server-backed parcelId / plotId**: Prototype uses array indices; real uses `parcelId` (string) + `plotId` (int). Integration needs to map prototype subplot index → real `parentPlotId` + sub-parcel index.
2. **No Buildings record**: Prototype stores a single building type per subplot; real `TerritoryView.base` is a full `Buildings` record with multiple building types and levels.
3. **No power/economy model**: Prototype lacks `power.supply/demand/efficiency`, `rates`, `capacity`.
4. **No ownership**: Prototype subplots are unowned; real `LandParcel.ownerId` / `subParcelOwnerIds` drive build/collect permissions.
5. **No battle state**: Prototype battle outcome is a string; real uses `activeBattleId` + battle-sequence captions.
6. **No server sync**: Prototype is fully client-side simulation; real refetches `/api/territory/{playerId}` every 4s.

## 6. Integration Recommendation

The prototype's subplot/territory/terraforming model is conceptually aligned with Frontier's LandParcel + sub-parcel system but is missing the server-backed identity fields (parcelId, plotId, ownerId) and Buildings record needed for real integration.

**Recommended approach**: Keep the prototype's visual layer (9-subplot grid, terraform bar, camera transitions) but back `state.subplots` with real `LandParcel` data fetched from `/api/territory/{playerId}`. Map prototype subplot index 0–8 → `subParcelOwnerIds[index]` / `subParcelArchetypes[index]`. Derive building type from `base.buildings`. Terraform level from `terraformLevel`. This preserves the prototype's UX while using authoritative server data.

## 7. Verification
- Prototype renders 9 subplots at territory/subplot camera levels (CDP confirmed: 60 FPS, unique WebGL screenshots per level)
- Subplot selection, terraforming (0→3 capped), battle offense/defense outcomes all confirmed functional via CDP
- Commander commands (strongest/weakest/storms/minerals/future/politics) produce correct notifications
