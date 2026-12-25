# 2026-12-25: one shared read for the territory map (Pilot 02)

Every client re-reads the whole base map every 10 seconds, and the server rebuilt the same answer for each of them. With
`TERRITORY_MAP_SHARED=true` one read answers everyone for at most 1 second, and is dropped as soon as the world is marked changed.
Off by default.

- `server/territory/mapRead.ts`: the handler. `server/wsServer.ts`: `worldRevision()`, which changes on every `markDirty()`.
- `script/bench-map-density.ts`: recorder on synthetic bases in a throwaway PostgreSQL.
- Tests: `server/territory/mapRead.spec.ts`. The sharing tests failed before the change.
- Settlement itself costs about 1.35 us per base, about 6% of a 2,000-base map read, so it was not the thing to speed up.
- Not measured: a world that changes many times a second, which causes more reads than the benchmark shows.
