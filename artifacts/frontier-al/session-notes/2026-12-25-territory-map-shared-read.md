# 2026-12-25: one shared read for the territory map (Pilot 02)

Every client re-reads the whole base map every 10 seconds, and the server rebuilt the same answer for each of them. With
`TERRITORY_MAP_SHARED=true` one map read answers everyone until something changes. Off by default.

- `server/territory/mapRead.ts`: the handler. `DbTerritoryStore.mapVersion()`: the PostgreSQL transaction snapshot, asked before each use.
  Equal snapshots see the same committed rows, so an answer is never stale, whichever server made the write. No migration.
- **First design replaced the same day.** It kept an answer for up to 1 second or until this process marked the world changed. With one
  server it was right. With three servers a write-heavy test found out-of-date maps, including wrong owners.
- `script/bench-map-density.ts` (bases and clients) and `script/bench-map-writes.ts` (writes, one and three servers): recorders on synthetic
  bases in a throwaway PostgreSQL. The second checks every response against the writes acknowledged before it was requested.
- Tests: `mapRead.spec.ts` (7 of 11 failed on the first design) and `mapRead.db.spec.ts`.
- Any commit in the database causes a new map read, also one unrelated to the map. That costs time, never correctness.
- Needs PostgreSQL 13 or newer.
