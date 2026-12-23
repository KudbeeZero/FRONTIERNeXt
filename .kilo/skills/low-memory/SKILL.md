---
name: low-memory
description: "FRONTIER low-memory development constraints: ~12-13 MB JS heap steady state target, 14.8 MB full state size concern, no paging for 21,000 plots, no instanced meshes (separate meshes per plot), 30s refetch interval, world cache (IndexedDB, hash-keyed) for static world table, client memory monitoring via CDP, server memory considerations for 21K plots + 4 AI factions, mobile device memory constraints. Use for memory optimization, performance budgeting, and low-resource development questions."
---

# Low-Memory Development Skill

## Memory Targets (Verified)

| Metric | Target | Current |
|--------|--------|---------|
| JS Heap steady state | — | 12-13 MB |
| Full state size | — | 14.8 MB |
| Frame time | ~16.7ms | 16.4-16.7ms |
| FPS | 60 | 60-61 |

## Memory Concerns

### 21,000 Plots
- Currently separate meshes per plot (no instanced meshes)
- Memory scales linearly with plot count
- **Recommendation**: Replace with instanced meshes before more players

### State Refetch
- 30s refetch interval for full state
- 14.8 MB full state payload
- **Recommendation**: Add paging/delta updates

### World Cache
- `client/src/lib/worldCache.ts` — IndexedDB, hash-keyed persistent cache
- `client/src/lib/stateSync.ts` — Snapshot + delta + WebSocket sync
- Reduces re-fetch of static world table data

## Memory Optimization Guidelines

1. **Instanced meshes**: One draw call per plot type instead of 21K separate meshes
2. **Delta sync**: Only transmit changed parcels via WebSocket
3. **Pagination**: Don't load all 21K plots at once; use viewport-based culling
4. **Cache static data**: World cache for biome, terrain, building type definitions
5. **Mobile constraints**: 360×800 minimum viewport, limited memory on phones

## Monitoring

- CDP validation: memory ~12-13 MB JS heap
- `FRONTIER_AUDIT_OUTPUT/PHASE5_PERFORMANCE_REPORT.md` — Performance metrics
- `FRONTIER_AUDIT_OUTPUT/SCREENSHOTS/` — Visual verification

## Files

- `client/src/lib/worldCache.ts` — Persistent world table cache
- `client/src/lib/stateSync.ts` — State sync with IndexedDB
- `server/engine/battle/resolve.ts` — Stateless deterministic resolver (no memory growth)
- `FRONTIER_AUDIT_OUTPUT/PHASE5_PERFORMANCE_REPORT.md` — Performance report
- `FRONTIER_AUDIT_OUTPUT/FRONTIER_OWNER_FINAL_REPORT.md` — Performance score (5/10)