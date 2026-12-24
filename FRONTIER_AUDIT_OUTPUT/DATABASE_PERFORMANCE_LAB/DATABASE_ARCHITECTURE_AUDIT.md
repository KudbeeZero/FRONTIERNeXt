# DATABASE ARCHITECTURE AUDIT — FRONTIER

## Scope
Audit every database interaction for full-table retrieval, unnecessary joins, duplicate queries, repeated calculations, background polling, and unnecessary writes. Measured rows/bytes/frequency/daily-monthly volume. Destination: Neon PostgreSQL.

## 1. Full-table retrievals

### getGameState() — `server/storage/db.ts:472-554`
Fetches in one parallel Promise.all:
- `allParcels` — `SELECT * FROM parcels` (db.ts:477) — full table every call.
- `allPlayers` — `SELECT * FROM players` (db.ts:478) — full table.
- `allBattles` — `SELECT * FROM battles` (db.ts:479) — full table (no WHERE/limit!).
- `recentEvents` — last 50 game events (db.ts:480) — limited, OK.
- `weaponHits` — weapon_hit events, last WEAPON_HIT_HISTORY (db.ts:481-482) — limited, OK.
- `[meta]` — single row game_meta (db.ts:483) — OK.
- `allSubParcels` — `SELECT parentPlotId, subIndex, ownerId, archetype FROM sub_parcels` (db.ts:484-489) — full table (189,000 rows) every call.
- `currentSeason` — single row — OK.

Then builds:
- `ownerMap` from allParcels (db.ts:507-512) — in-memory grouping.
- `playerFactionMap` from allPlayers (db.ts:517-519) — in-memory.
- `ascendCirculating` = sum of all player balances (db.ts:522) — O(N) in memory.
- `computeLeaderboard(allPlayers, allParcels)` (db.ts:545) — O(N+M) in memory.

**Impact**: With 100,000 players and 189,000 subplots, getGameState() reads ~190k+ rows per call and builds large in-memory maps. Called by every client initial connect and after StateFeed reload. Daily/monthly volume: unknown without telemetry; estimated from request rate.

### getSlimGameState() — `server/storage/db.ts:556`
7-column slim parcel fetch (db.ts:561-570) + slim players + battles. Better projection but still full-table (no WHERE per-player). This is the lighter read used by commander session (server/commander/session.ts:59).

### getSubParcels() — `server/storage/db.ts:2468-2475`
`SELECT * FROM sub_parcels WHERE parent_plot_id = ?` (db.ts:2470-2473). Good scoping, but `SELECT *` fetches all columns. Index `sub_parcels_parent_plot_idx` (db-schema.ts) supports the WHERE. Returns 9 rows max per parent — efficient IF index used.

## 2. Background polling / writes

- StateFeed (`server/stateFeed.ts`) — in-memory copy, maxAgeMs 2000, delta sync. Good design: replaces full DB read per client. NOT the bottleneck.
- wsServer.ts — dirty-flag + 1.5s flush interval. One DB read + one broadcast per flush. Good.
- Pool stats interval (`server/db.ts:124-128`) — every 60s logs stats when connections exist. Minor.
- `resolveBattles()` called inside getGameState() (db.ts:474) — triggers battle resolution on every full-state read. This is a write side-effect inside a read path — notable: any getGameState() call can mutate battles.

## 3. Connections / pooling
- Pool max: 10 (`server/db.ts:43`). connectionTimeout 15s, idleTimeout 30s, keepAlive true. Good for Neon free tier.
- Retry wrapper (`server/db.ts:143-179`) with 3 retries and backoff. Good for cold starts.

## 4. Missing / weak constraints
- `sub_parcels` has NO `UNIQUE(parent_plot_id, sub_index)` — duplicates possible.
- `sub_parcels` has `sub_parcels_parent_plot_idx` and `sub_parcels_owner_idx` — good for scoping but `SELECT *` in getSubParcels() fetches full columns.

## 5. Estimated volume (to be confirmed by telemetry)
- Full-table reads per getGameState(): ~21000 parcels + N players + all battles + 189000 subplots.
- If getGameState is called C times/day (clients + reloads), daily rows read ≈ C × (21000 + N + battles + 189000).
- Monthly = 30× that.

## 6. Findings register
| ID | Finding | Severity | Location |
|----|---------|----------|----------|
| F1 | getGameState full-table read incl. all battles and all subplots | High | db.ts:477-489 |
| F2 | resolveBattles inside getGameState (write in read path) | High | db.ts:474 |
| F3 | No UNIQUE(parent_plot_id, sub_index) | Medium | db-schema.ts |
| F4 | getSubParcels SELECT * instead of projection | Low | db.ts:2470 |
| F5 | getSlimGameState still full-table (no per-player scoping) | Medium | db.ts:556 |
| F6 | Neon pool max=10 may bottleneck 100k-player scaling | Medium | db.ts:43 |

## 7. Pfizer research / harness
No Pfizer mathematical optimization research or simulated database harness found in repo (searched .md/.txt/.csv/.json). This lab provides the harness.

## 8. Proposed architecture summary
Immutable geo assets (versioned), sparse sub_parcels with UNIQUE(parent_plot_id, sub_index), ownership summary cache, lazy loading per player, versioned deltas, browser static caching. Detail in SUBPLOT_OPTIMIZATION.md.
