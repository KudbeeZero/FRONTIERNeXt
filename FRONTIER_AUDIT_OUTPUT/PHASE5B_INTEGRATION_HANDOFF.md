# Phase 5B — Claude Integration Handoff

## Overview

This document describes 10 reusable components from the Phase 5 Planetary Lab prototype, ready for integration into Claude's Frontier client. Each component includes dependencies, estimated effort, existing Frontier equivalents, and integration risks.

**Prototype location**: `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html`
**Baseline preserved**: `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.baseline.html`

---

## Component 1: Camera Interpolation

### Description
Smooth cubic-ease camera transitions between 6 planetary view levels (deepspace → orbit → continental → territory → subplot → settlement). Maintains geographic continuity via lat/lng → screen projection.

### Code Location
Lines ~1300-1360 in prototype: `cameraTransition` object with `fromPos/fromTgt → toPos/toTgt`, `progress`, `duration`, ease function `1 - Math.pow(1 - t, 3)`.

### Dependencies
- None (pure math)
- WebGL rendering context for display

### Estimated Effort
- **Low** — 1-2 days to port to React/Three.js

### Existing Frontier Equivalent
- `client/src/hooks/useGlobeCamera.ts` — handles flight to territory, tilted close view, idle auto-rotate
- `client/src/lib/globe/flight.ts` — `FLIGHT_SECONDS`, `flightPosition`, `territoryView`, `tiltWeight`

### Integration Risks
- **Low**: Pure mathematical component, no data dependencies
- Must coordinate with existing `useGlobeCamera` to avoid conflicting camera control
- Commander navigation in prototype modifies camera directly — must route through existing camera hook

---

## Component 2: Atmospheric Rendering

### Description
WebGL-based planet rendering with biome-colored regions, starfield, grid lines, and atmospheric depth cues. Uses immediate-mode WebGL drawRect for primitives.

### Code Location
`drawStarfield()`, `drawGridLines()`, `drawContinents()`, `drawSphere()`, `drawBuilding()` functions.

### Dependencies
- WebGL context
- `BIOME_COLORS` map (10 biome types)
- `BUILDING_COLORS` map (7 building types)

### Estimated Effort
- **Medium** — 3-5 days to port from immediate-mode WebGL to instanced rendering

### Existing Frontier Equivalent
- `client/src/components/game/land/` — land parcel rendering components
- `shared/schema.ts` `biomeColors` — biome color definitions

### Integration Risks
- **Medium**: Immediate-mode WebGL won't scale to 21,000 parcels; needs instanced rendering or batching
- Color schemes must match existing `biomeColors` in `shared/schema.ts:112`
- No atmospheric scattering shader — flat colors only

---

## Component 3: Territory Highlighting

### Description
Highlights specific territories on the globe based on Commander answers. Uses `focus` object with `parcelId`, `plotId`, `lat`, `lng`, `reason` to select and emphasize a target.

### Code Location
`simulateCommanderAnswer()` returns `focus` objects; `setCameraForCommander()` navigates to focused parcel.

### Dependencies
- Real parcel data (lat/lng from `/api/game/slim-state`)
- Commander answer service (`/api/intelligence/commander-answer`)
- Camera interpolation (Component 1)

### Estimated Effort
- **Low** — 1-2 days

### Existing Frontier Equivalent
- `shared/commander.ts` `FocusTarget` interface — `parcelId, plotId, lat, lng, reason`
- `server/intelligence/commanderAnswers.ts` — `answerCommanderQuestion()` returns `FocusTarget | null`

### Integration Risks
- **Low**: Direct mapping to existing `FocusTarget` interface
- Requires auth session for player-scoped commander answers

---

## Component 4: Subplot Visualization

### Description
9-subplot grid per territory (center HQ + 8 surrounding). Each subplot shows building type, resources, terraform level, and selection state. Clickable subplot buttons.

### Code Location
`drawSubplotView()`, `renderSubplotGrid()`, `state.subplots[]` array with 9 entries.

### Dependencies
- Real parcel sub-parcel data (`subParcelOwnerIds[9]`, `subParcelArchetypes[9]`)
- `LandParcel.isSubdivided` flag

### Estimated Effort
- **Medium** — 3-4 days

### Existing Frontier Equivalent
- `shared/schema.ts:1007` `SubParcel` interface — `parentPlotId, subParcelId, archetype, ownerId, ...`
- `shared/schema.ts:258-262` — `isSubdivided`, `subParcelOwnerIds`, `subParcelArchetypes` on `LandParcel`

### Integration Risks
- **Medium**: Requires `isSubdivided === true` on parcels; not all parcels are subdivided
- Prototype uses array index 0-8; real system uses `parentPlotId + sub-parcel index` mapping

---

## Component 5: Building Representation

### Description
Visual representation of 6 building types (headquarters, mine, farm, power_plant, warehouse, research_facility) with distinct colors and sizes. Building level affects visual scale.

### Code Location
`BUILDING_COLORS` map, `drawBuilding()` function, `inferBuildingFromParcel()` heuristic.

### Dependencies
- `TerritoryView.base.buildings` record (BuildingType → level)
- `BUILDING_TYPES` from `shared/territory.ts:8`

### Estimated Effort
- **Low** — 1-2 days

### Existing Frontier Equivalent
- `shared/territory.ts:8-16` — `BUILDING_TYPES`, `BuildingType`
- `shared/territory.ts:69-75` — `BaseState` with `buildings: Buildings`
- `shared/territory.ts:26-33` — `BUILDING_INFO` with names/descriptions

### Integration Risks
- **Low**: Direct 1:1 mapping to existing `BuildingType` enum
- Prototype infers building from biome/defense when real data unavailable — must use real `base.buildings` in production

---

## Component 6: Terraforming Transitions

### Description
Progressive terraforming levels (0→3) with visual changes per level. Terrain color and building appearance change as terraform level advances.

### Code Location
`state.terraformLevel`, `advanceTerraform()`, terraform bar in UI, `drawRect` color modulation per level.

### Dependencies
- `LandParcel.terraformLevel` (0-N cumulative count)
- `LandParcel.terraformStatus` ("none" | "active" | "degraded")
- `LandParcel.hazardLevel`, `LandParcel.stability`

### Estimated Effort
- **Low** — 1-2 days

### Existing Frontier Equivalent
- `shared/schema.ts:264-272` — `hazardLevel`, `stability`, `terraformStatus`, `terraformLevel`, `terraformType`
- `client/src/parcelSystem.ts` — `applyTerraform()`, `payAndTerraform()`, `canTerraformParcel()`
- `shared/schema.ts:483` — terraforming curriculum (hazard/stability 0-100 gauges)

### Integration Risks
- **Low**: Direct field mapping
- Visual progression is prototype-only; real system needs artist-authored terraform visuals per level

---

## Component 7: Commander Navigation

### Description
6 Commander questions (civilization, vulnerable, expand, under_attack, afford_upgrade, attention) each returning text answer, evidence plot IDs, focus target, and globe actions. Navigates globe to relevant territory on answer.

### Code Location
`simulateCommanderAnswer()`, `askCommander()`, `setCameraForCommander()`, `renderCommanderAnswer()`.

### Dependencies
- `/api/intelligence/commander-answer` (requires auth session)
- Camera interpolation (Component 1)
- Territory highlighting (Component 3)

### Estimated Effort
- **Medium** — 3-4 days (auth integration is the bulk)

### Existing Frontier Equivalent
- `server/intelligence/commanderAnswers.ts` — `answerCommanderQuestion()` implements all 6 questions
- `shared/commander.ts` — `CommanderQuestion`, `CommanderAnswer`, `FocusTarget`, `CommanderAction`
- `server/intelligence/commanderBriefing.ts` — `buildCommanderBriefing()`

### Integration Risks
- **Medium**: Requires valid auth session (wallet signature via `/api/auth/verify`)
- Without auth, all commander answers fall back to simulation (must be visibly labeled)
- Prototype's `simulateCommanderAnswer()` derives answers from parcel data — real system uses server-authoritative answers

---

## Component 8: Tactical Overlays

### Description
8 switchable strategic overlays: economic prosperity, military strength, political influence, resource concentration, environmental health, weather and storms, infrastructure, territorial vulnerability. Each reveals strategic information via color modulation.

### Code Location
`setPerspective()`, `.perspective-chip` UI, overlay logic in render loop.

### Dependencies
- Parcel attributes: defenseLevel, activeBattleId, ironStored/fuelStored/crystalStored, hazardLevel, stability, buildings, faction
- Real data from `/api/game/slim-state` or `/api/territory/:playerId`

### Estimated Effort
- **Medium** — 3-5 days (shader/overlay implementation)

### Existing Frontier Equivalent
- `shared/territory.ts` — `TerritoryView` with defenseLevel, influence, base, rates, power
- `shared/schema.ts` — `LandParcel` with hazardLevel, stability, influence, effectiveFaction

### Integration Risks
- **Medium**: Overlay shaders need to be authored; prototype uses simple color tinting
- Some overlays (weather, storms) have no real data source — must be clearly labeled as simulation
- Economic overlay requires production rates not in viewer-scoped state

---

## Component 9: Battle Replay

### Description
8-phase cinematic battle sequence: threat detection → commander warning → fleet approach → defensive activation → subplot targeting → building damage → tactical response → after-action report. Visual only, never modifies authoritative outcomes.

### Code Location
`BATTLE_PHASES` array, `startBattleReplay()`, `runBattleReplay()`, `.battle-replay` UI.

### Dependencies
- Real battle data: `parcel.activeBattleId`, `scoped.battles` from game state
- Camera interpolation for cinematic movement

### Estimated Effort
- **Medium** — 3-5 days

### Existing Frontier Equivalent
- `shared/battle-sequence.ts` — battle captions (lock, transit, impact, victory/defense held)
- `server/engine/battle/resolve.ts` — deterministic battle resolution
- `shared/sequenceFromBattle.ts` — `ParcelFacts` for cinematic context

### Integration Risks
- **High**: Must NEVER modify authoritative battle outcomes — replay is visualization only
- Real battle data requires auth and may not be available for all battles
- Hypothetical responses must be in simulation mode, clearly labeled

---

## Component 10: Performance Management

### Description
FPS measurement, frame-time percentile tracking, memory monitoring, WebGL error detection. Quality badge display and frame-time percentiles (p1, p50, p90, p99).

### Code Location
`state.fps`, `state.frameTime`, `state.frameTimes[]`, `draw()` FPS calculation, `hudFps`, `hudFrameTime` elements.

### Dependencies
- `performance.now()` for timing
- `performance.memory` for JS heap (Chrome-only)
- `gl.getError()` for WebGL error checking

### Estimated Effort
- **Low** — 1 day

### Existing Frontier Equivalent
- None directly — no existing client-side performance monitoring in Frontier

### Integration Risks
- **Low**: Read-only monitoring, no side effects
- `performance.memory` is Chrome-only; not available in Firefox/Safari
- JS heap ≠ total memory — must document this distinction

---

## Integration Priority Order

| Priority | Component | Effort | Risk |
|----------|-----------|--------|------|
| 1 | Camera Interpolation | Low | Low |
| 2 | Building Representation | Low | Low |
| 3 | Performance Management | Low | Low |
| 4 | Territory Highlighting | Low | Low |
| 5 | Commander Navigation | Medium | Medium |
| 6 | Subplot Visualization | Medium | Medium |
| 7 | Terraforming Transitions | Low | Low |
| 8 | Tactical Overlays | Medium | Medium |
| 9 | Atmospheric Rendering | Medium | Medium |
| 10 | Battle Replay | Medium | High |

## Cross-Cutting Requirements

1. **Read-only data bridge** — Proxy must enforce GET-only and explicit endpoint allowlist (see PHASE5B_VALIDATION_REPORT.md gap analysis)
2. **Auth-aware fallback** — Player-scoped endpoints require auth; simulate when 401
3. **Visible labeling** — All simulated data must carry LIVE/SIM/UNAVAILABLE badges
4. **No MainNet** — Only LocalNet/TestNet connections
5. **No state mutation** — All API calls are GET/read-only

## Files for Reference

| File | Purpose |
|------|---------|
| `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html` | Phase 5 prototype source |
| `FRONTIER_AUDIT_OUTPUT/PHASE5_FEATURE_MATRIX.md` | LIVE vs SIMULATED vs UNAVAILABLE classification |
| `FRONTIER_AUDIT_OUTPUT/PHASE5_PERFORMANCE_REPORT.md` | Performance metrics |
| `FRONTIER_AUDIT_OUTPUT/PHASE5B_VALIDATION_REPORT.md` | Validation findings (including proxy gaps) |
| `FRONTIER_AUDIT_OUTPUT/PHASE4_TERRITORY_COMPARISON.md` | Simulated vs real data model mapping |
| `FRONTIER_AUDIT_OUTPUT/PHASE4_INTEGRATION_RECOMMENDATION.md` | Phase 4 integration approach |
| `SCREENSHOTS/phase5/` | Desktop validation (25 images) |
| `SCREENSHOTS/phase5_mobile/` | Mobile validation (24 images) |
