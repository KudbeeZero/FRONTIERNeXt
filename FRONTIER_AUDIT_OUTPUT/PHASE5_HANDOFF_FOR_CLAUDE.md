# Phase 5 — Implementation Handoff for Claude

## Overview

The Planetary Lab prototype (Phase 5) is a standalone, read-only demonstration of living territory integration with real Frontier game data. It lives exclusively in `FRONTIER_AUDIT_OUTPUT/` and does NOT modify any application source code.

**Prototype**: `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html`
**Baseline preserved**: `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.baseline.html`
**Proxy server**: `C:\Users\domin\AppData\Local\Temp\kilo\proxy_server.py` (port 5050 → port 5000)

## Architecture

### Data Flow (Read-Only)

```
Frontier Game Server (port 5000)
    ↓ GET /api/game/slim-state, /api/factions, /api/economics, /api/territory-map
Python Proxy (port 5050, server-to-server, no CORS changes)
    ↓ Same-origin fetch
Planetary Lab Prototype (port 5050)
    ↓ Client-side rendering
WebGL Canvas (6 camera levels)
```

### Key Design Decisions

1. **No CORS weakening**: The proxy is server-to-server; the browser makes same-origin requests to port 5050.
2. **No authentication bypass**: Player-scoped endpoints (`/api/territory/:playerId`, `/api/commander/*`, `/api/intelligence/*`) require valid session cookies. The prototype gracefully falls back to simulation on 401.
3. **No secrets exposed**: No mnemonics, tokens, or private keys in the prototype or reports.
4. **No database writes**: All API calls are GET/read-only.
5. **No MainNet connections**: Only local TestNet server on port 5000.

## Components for Claude to Integrate

### 1. Real-Data Bridge Adapter (`app.ts` equivalent)

The prototype's `apiFetch()` + `loadLiveData()` pattern should be adapted into a TypeScript service:

```typescript
// Conceptual adapter for Claude's client
class FrontierDataAdapter {
  private baseUrl: string; // e.g., 'http://localhost:5000'
  
  async fetchParcels(): Promise<LandParcel[]> {
    const res = await fetch('/api/game/slim-state');
    const data = await res.json();
    return data.parcels;
  }
  
  async fetchFactions(): Promise<Faction[]> {
    const res = await fetch('/api/factions');
    const data = await res.json();
    return data.factions;
  }
  
  async fetchEconomics(): Promise<Economics> {
    const res = await fetch('/api/economics');
    return res.json();
  }
  
  async fetchTerritoryMap(): Promise<MapBase[]> {
    const res = await fetch('/api/territory-map');
    const data = await res.json();
    return data.bases;
  }
  
  async askCommander(question: CommanderQuestion): Promise<CommanderAnswer> {
    const res = await fetch(`/api/intelligence/commander-answer?question=${question}`);
    return res.json();
  }
}
```

### 2. Commander Experience (6 Questions)

The prototype implements all 6 commander questions with real data fallback:

| Question | API Endpoint | Prototype Handler |
|----------|-------------|-------------------|
| "My civilization" | `/api/intelligence/commander-answer?question=civilization` | `simulateCommanderAnswer('civilization')` |
| "Most vulnerable" | `/api/intelligence/commander-answer?question=vulnerable` | `simulateCommanderAnswer('vulnerable')` |
| "Where to expand" | `/api/intelligence/commander-answer?question=expand` | `simulateCommanderAnswer('expand')` |
| "Incoming threats" | `/api/intelligence/commander-answer?question=under_attack` | `simulateCommanderAnswer('under_attack')` |
| "What can I upgrade" | `/api/intelligence/commander-answer?question=afford_upgrade` | `simulateCommanderAnswer('afford_upgrade')` |
| "Needs attention" | `/api/intelligence/commander-answer?question=attention` | `simulateCommanderAnswer('attention')` |

Each answer includes: `answer` (text), `evidencePlotIds` (plot numbers), `focus` (parcel to highlight), `actions` (globe actions).

### 3. Camera System (6 Levels)

```
deepspace → orbit → continental → territory → subplot → settlement
```

- Smooth cubic ease interpolation between levels (1.5s duration)
- `cameraTransition` object with fromPos/fromTgt → toPos/toTgt
- Geographic continuity preserved via lat/lng → screen projection

### 4. Living Territories (Building Types)

From `shared/territory.ts` BUILDING_TYPES:
- headquarters, mine, farm, power_plant, warehouse, research_facility

Each building type has a distinct WebGL color and size in the prototype. Real integration should use `TerritoryView.base.buildings` record.

### 5. Planetary Perspectives (8 Overlays)

1. Economic prosperity — based on resource production rates
2. Military strength — based on defenseLevel + activeBattleId
3. Political influence — based on faction territory counts
4. Resource concentration — based on iron/fuel/crystal stored
5. Environmental health — based on hazardLevel + stability + terraformStatus
6. Weather and storms — simulated (real weather not in API)
7. Infrastructure — based on building count + construction status
8. Territorial vulnerability — based on defenseLevel + activeBattleId

## Files to Reference

| File | Purpose |
|------|---------|
| `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html` | Phase 5 prototype (complete, standalone) |
| `FRONTIER_AUDIT_OUTPUT/PHASE5_FEATURE_MATRIX.md` | LIVE vs SIMULATED vs UNAVAILABLE classification |
| `FRONTIER_AUDIT_OUTPUT/PHASE5_PERFORMANCE_REPORT.md` | Performance metrics and recommendations |
| `FRONTIER_AUDIT_OUTPUT/PHASE4_TERRITORY_COMPARISON.md` | Simulated vs real data model mapping |
| `FRONTIER_AUDIT_OUTPUT/PHASE4_INTEGRATION_RECOMMENDATION.md` | Integration approach for Claude |
| `SCREENSHOTS/phase5/` | Desktop validation screenshots (25 images) |
| `SCREENSHOTS/phase5_mobile/` | Mobile validation screenshots (24 images) |
| `SCREENSHOTS/cinematic/` | Phase 4 cinematic walkthrough (19 images) |

## Real Data Models (from source)

### LandParcel (`shared/schema.ts:229`)
Key fields: id, plotId, lat, lng, biome, richness, ownerId, ownerType, defenseLevel, ironStored, fuelStored, crystalStored, storageCapacity, lastMineTs, activeBattleId, yieldMultiplier, improvements, hazardLevel, stability, terraformStatus, terraformLevel, terraformType, isSubdivided, subParcelOwnerIds[9], subParcelArchetypes[9], effectiveFaction

### TerritoryView (`shared/territory.ts:331`)
Key fields: parcelId, plotId, lat, lng, terrain, influence, defenseLevel, underAttack, base (buildings + construction), rates, capacity, power, advice

### CommanderAnswer (`server/intelligence/commanderAnswers.ts:39`)
Key fields: question, answer, evidencePlotIds[], focus (parcelId, plotId, lat, lng, reason), actions[] (show_on_globe, inspect_territory, view_defenses, review_resources)

## Integration Steps for Claude

1. **Create the data adapter** — Fetch from `/api/game/slim-state`, `/api/factions`, `/api/economics`, `/api/territory-map` (no auth needed)
2. **Map parcels to subplots** — Use `subParcelOwnerIds[9]` / `subParcelArchetypes[9]` for 9-subplot model
3. **Wire Commander Q&A** — Connect 6 questions to `/api/intelligence/commander-answer` (requires auth)
4. **Add camera transitions** — Port the cubic ease interpolation from the prototype
5. **Add building visualization** — Use `base.buildings` to render building types per parcel
6. **Add perspectives** — Implement 8 overlay shaders based on parcel attributes
7. **Preserve simulation fallback** — When API is unavailable, use simulated data (clearly marked)

## Testing Status

- ✅ All 6 camera levels render at 60 FPS
- ✅ Real data: 21,000 parcels, 4 factions, TestNet economics
- ✅ Commander Q&A: 6 questions functional (simulated + live fallback)
- ✅ Battle replay: 8-phase cinematic sequence
- ✅ Mobile: 8 devices tested, all 60 FPS
- ✅ WebGL: 0 errors
- ✅ Memory: 13 MB steady state
- ❌ Full app integration: NOT tested (prototype is standalone)

## Constraints Respected

- No application source modifications
- No new worktrees or branches
- No commits, pushes, or deployments
- No database writes
- No blockchain transactions
- No paid services
- No MainNet connections
- No interference with Claude's development
- No credentials exposed
- CORS not weakened
- Authentication respected (401 → simulation fallback)
