# Phase 4 Planetary Lab — Integration Recommendation for Claude

## Summary
The enhanced `FRONTIER_PLANETARY_LAB.html` prototype (Phase 4) has been fully validated via Chrome CDP: all 6 camera levels render at 60 FPS with unique WebGL screenshots, subplot selection/terraforming/battle decisions/commander commands all function correctly, and a 19-shot cinematic walkthrough was recorded. The prototype is standalone (no dependency on the Frontier app runtime) and lives in `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html`.

## What was built (prototype)
- **6 camera levels**: deepspace, orbit, continental, territory, subplot, settlement — each with distinct WebGL rendering and smooth transitions
- **9-subplot model**: center HQ + 8 surrounding subplots, each with building type, resources (iron/fuel/crystal), terraform state
- **Subplot selection**: click any subplot index 0–8; camera transitions to it
- **Terraforming**: progressive levels 0→3, terrain/building visuals change per level
- **Battle decisions**: offense/defense with different outcome narratives
- **Commander commands**: strongest/weakest/storms/minerals/future/politics — each moves camera and shows notification
- **Smooth camera transitions**: `cameraTransition` interpolation (fromPos/fromTgt → toPos/toTgt over configurable duration)

## What was verified (CDP, read-only)
- All 6 levels: 60 FPS, 16.7ms frame time, unique WebGL screenshots per level
- Subplot grid renders 9 distinct subplots
- Terraform advances 0→1→2→3 (capped at 3)
- Battle offense → "Shields breached at 42%"; defense → "Shields hold at 98%"
- Commander commands all produce correct notifications
- 19 cinematic screenshots captured covering full walkthrough
- Baseline copy preserved at `FRONTIER_PLANETARY_LAB.baseline.html`

## Comparison: simulated vs real Frontier data

| Prototype concept | Real Frontier equivalent (`artifacts/frontier-al/`) | Integration gap |
|---|---|---|
| `state.subplots[]` (9 entries) | `LandParcel.subParcelOwnerIds[9]` + `subParcelArchetypes[9]` | Prototype uses array index; real uses parent plot + sub-parcel index |
| `state.territory.lat/lon` | `TerritoryView.lat/lng` | Direct match |
| `state.subplots[i].building` | `TerritoryView.base.buildings` (Buildings record) | Prototype: single type; real: multi-building record + levels |
| `state.subplots[i].resources` | `LandParcel.ironStored/fuelStored/crystalStored` | Direct match |
| `state.terraformLevel` | `LandParcel.terraformLevel` | Direct match |
| `state.selectedSubplot` | `subParcelOwnerIds[index]` / `subParcelArchetypes[index]` | Conceptual match |
| `state.battleOutcome` | `battle-sequence.ts` captions (VICTORY/DEFENSE HELD) | Conceptual match |
| `state.cameraMode`/`cameraTransition` | Client-side only (no server equivalent) | Prototype-only view layer |

## Recommended integration approach for Claude

**Do not copy the prototype's simulated data into the app.** Instead, back the prototype's visual layer with real server data:

1. **Fetch real territory data** from `GET /api/territory/{playerId}` (refetch every 4s, matching `useTerritory`)
2. **Map prototype subplot index 0–8** → `LandParcel.subParcelOwnerIds[index]` / `subParcelArchetypes[index]` (requires `isSubdivided === true`)
3. **Derive building type** from `TerritoryView.base.buildings`
4. **Derive terraform level** from `LandParcel.terraformLevel`
5. **Derive resources** from `LandParcel.ironStored/fuelStored/crystalStored`
6. **Keep camera transitions client-side** (they're view-only; no server equivalent)
7. **Battle decisions** → use real `activeBattleId` + battle-sequence captions instead of hardcoded strings

## Files
- Prototype: `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html`
- Baseline: `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.baseline.html`
- Comparison report: `FRONTIER_AUDIT_OUTPUT/PHASE4_TERRITORY_COMPARISON.md`
- Cinematic screenshots: `FRONTIER_AUDIT_OUTPUT/SCREENSHOTS/cinematic/`
- Validation screenshots: `FRONTIER_AUDIT_OUTPUT/SCREENSHOTS/validation/`

## Testing status
- CDP validation: PASSED (all features functional, 60 FPS sustained)
- App integration: NOT tested (prototype is standalone; integration with Frontier client is recommended future work, untested)
