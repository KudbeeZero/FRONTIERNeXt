---
name: cinematic-globe
description: "Cinematic 3D globe and WebGL rendering for FRONTIER: 6 camera levels (deepspace, orbit, continental, territory, subplot, settlement), smooth cubic-ease transitions, instanced meshes for 21,000 plots, biome-colored rendering, battle indicators, planetary perspectives (8 overlays), battle replay (8 phases), terraforming visualization (0-3), subplot selection (0-8). Use for globe rendering, camera systems, WebGL performance, and visual feature questions."
---

# Cinematic Globe & WebGL Skill

## Camera System (6 Levels)

```
deepspace → orbit → continental → territory → subplot → settlement
```

- Smooth cubic-ease interpolation (1.5s duration)
- `cameraTransition` object with fromPos/fromTgt → toPos/toTgt
- Geographic continuity via lat/lng → screen projection
- All 6 levels render at 60 FPS (verified via CDP)

## Globe Rendering

- **21,000 plots** across 8 biomes: desert, forest, ice, toxic, plains, mountain, tundra, volcanic, swamp, water
- **Biome-colored rendering**: each biome has distinct WebGL color
- **Building types**: headquarters, mine, farm, power_plant, warehouse, research_facility
- **Battle indicators** on contested plots
- **Instanced meshes needed**: currently separate meshes per plot (perf risk at 21K)

## Planetary Perspectives (8 Overlays)

1. Economic prosperity — resource production rates
2. Military strength — defenseLevel + activeBattleId
3. Political influence — faction territory counts
4. Resource concentration — iron/fuel/crystal stored
5. Environmental health — hazardLevel + stability + terraformStatus
6. Weather and storms — simulated (not in real API)
7. Infrastructure — building count + construction status
8. Territorial vulnerability — defenseLevel + activeBattleId

## Battle Replay (8 Phases)

Cinematic battle sequence rendered on globe arcs/impacts:
Recon → Deployment → Opening Volley → Maneuver → Melee → Resolution → Pillage → Aftermath

## Terraforming (0→3)

- 4 terraform levels with visual progression
- Cost and time modifiers from Commander DNA (Adaptability, Engineering)
- Biome transition penalties

## Subplot Selection (0→8)

- 9-subplot model per plot (3×3 grid)
- `subParcelOwnerIds[9]`, `subParcelArchetypes[9]`
- Subplot archetype unlock speed from DNA Adaptability

## Performance Targets

- **FPS**: 60-61 (frame time ~16.4-16.7 ms)
- **Memory**: ~12-13 MB JS heap steady state
- **WebGL**: 0 errors
- **Mobile**: 8 device configs tested, all 60 FPS

## Files

- `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html` — Phase 5 prototype (complete)
- `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.baseline.html` — Phase 4 baseline (preserved)
- `FRONTIER_AUDIT_OUTPUT/PHASE5_HANDOFF_FOR_CLAUDE.md` — Integration handoff
- `FRONTIER_AUDIT_OUTPUT/PHASE5_FEATURE_MATRIX.md` — LIVE vs SIM vs UNAVAILABLE classification
- `FRONTIER_AUDIT_OUTPUT/SCREENSHOTS/phase5/` — Desktop validation screenshots (25)
- `FRONTIER_AUDIT_OUTPUT/SCREENSHOTS/phase5_mobile/` — Mobile validation screenshots (24)
- `artifacts/frontier-al/client/src/components/game/globe/**` — Real globe implementation

## Constraints

- No application source modifications (prototype is standalone in FRONTIER_AUDIT_OUTPUT/)
- No CORS weakening (server-to-server proxy only)
- Authentication respected (401 → simulation fallback)
- No database writes, no blockchain transactions