# Phase 5 — Live vs Simulated vs Unavailable Feature Matrix

## Data Source Classification

| Feature | LIVE (Real Frontier API) | SIMULATED (Prototype) | UNAVAILABLE | Notes |
|---------|-------------------------|----------------------|-------------|-------|
| Planet geography & biomes | ✅ Parcels from `/api/game/slim-state` (21,000 parcels) | ✅ Fallback simulated parcels | — | Live data has full parcel attributes |
| Territory ownership | ✅ ownerId, ownerType, effectiveFaction per parcel | ✅ Simulated ownership | — | Live: ownerId from DB; Sim: player-1/ai-1/null |
| Player territories | ✅ Filter parcels by viewer's ownerId | ✅ Simulated player parcels | — | Requires auth session for player-scoped data |
| Subplots | ✅ Built from real parcel data (9-subplot model) | ✅ 9 simulated subplots | — | Real: uses parentPlotId + subParcelOwnerIds[9] |
| Buildings & construction | ✅ base.buildings from TerritoryView | ✅ Inferred from parcel data | Construction timers | Real: BuildingType levels; Sim: single type per subplot |
| Resource production | ✅ ironStored, fuelStored, crystalStored | ✅ Simulated resource values | Production rates | Real: per-parcel storage; Sim: fixed values |
| Commander identity | ⚠️ Requires auth (401 without session) | ✅ All 6 questions answered | — | Live: `/api/intelligence/commander-answer` needs auth |
| Faction control | ✅ `/api/factions` (4 factions with territory counts) | ✅ Simulated factions | — | Live: NEXUS-7, KRONOS, VANGUARD, SPECTRE |
| Active battles | ✅ activeBattleId per parcel | ✅ Simulated battle indicators | Battle outcomes | Live: from parcel.activeBattleId; Sim: visual only |
| Environmental events | ✅ hazardLevel, stability, terraformStatus | ✅ Simulated terraforming | Weather system | Real: terraform data; Sim: visual progression |
| ASCEND token economics | ✅ `/api/economics` (TestNet) | — | MainNet data | Live: TestNet ASA 1005; MainNet requires pinned ASCEND_ASA_ID |
| Camera transitions | — | ✅ Smooth cubic ease interpolation | — | Client-side only; no server equivalent |
| Perspectives overlays | — | ✅ 8 strategic overlays | — | Client-side visualization only |
| Battle replay | ⚠️ Uses real battle data when available | ✅ Cinematic battle sequence | Authoritative outcomes | Never modifies authoritative battle results |

## Data Classification Legend

- **LIVE**: Data retrieved from the actual Frontier game server via read-only API endpoints (proxied through port 5050 → port 5000). No writes, no authentication bypass, no credential exposure.
- **SIMULATED**: Prototype-generated data for demonstration and testing. Clearly marked with `dataSource: 'sim'` badge in UI.
- **UNAVAILABLE**: Data that cannot be retrieved due to authentication requirements, MainNet restrictions, or architectural limitations.

## API Contracts Used (Read-Only)

| Endpoint | Method | Auth Required | Data Classification | Notes |
|----------|--------|---------------|---------------------|-------|
| `/api/game/slim-state` | GET | No | LIVE | Full parcel list (21,000 parcels) |
| `/api/game/state` | GET | No | LIVE | Full game state with viewer scoping |
| `/api/game/parcel/:id` | GET | No | LIVE | Individual parcel details |
| `/api/game/player/:id` | GET | No | LIVE | Player record |
| `/api/factions` | GET | No | LIVE | Faction roster with territory counts |
| `/api/economics` | GET | No | LIVE | ASCEND token economics (TestNet) |
| `/api/territory-map` | GET | No | LIVE | Map bases with buildings |
| `/api/territory/:playerId` | GET | Yes | LIVE | Player-scoped territory overview |
| `/api/commander/:playerId` | GET | Yes | LIVE | Commander session |
| `/api/intelligence/commander-answer` | GET | Yes | LIVE | Commander Q&A (6 questions) |
| `/api/intelligence/commander-briefing` | GET | Yes | LIVE | Commander briefing |

## Authentication Model

- Read-only data endpoints (`/api/game/*`, `/api/factions`, `/api/economics`, `/api/territory-map`) do NOT require authentication.
- Player-scoped endpoints (`/api/territory/:playerId`, `/api/commander/:playerId`, `/api/intelligence/*`) require a valid session cookie from `/api/auth/verify` (wallet signature).
- The prototype respects this: it attempts live data first, falls back to simulation on 401/unauthenticated responses.
- No credentials are stored, logged, or exposed. CORS is not weakened — the proxy is server-to-server.

## Disk & Resource Usage

| Resource | Usage | Notes |
|----------|-------|-------|
| Disk (C:) | 6.5 GB free | Cleaned temp files before starting |
| RAM | 0.88 GB free | Avoided memory-intensive builds |
| Chrome | ~20 tabs, ~700MB total | CDP-controlled, loopback only |
| Proxy server | Python HTTP on 127.0.0.1:5050 | Read-only, server-to-server |
