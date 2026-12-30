# Redis in trouble: tested (2026-12-29)

A stand-in on this computer (`server/testing/fakeRedis.ts`) refuses, answers nonsense, never answers or forgets everything. No real Redis was used.

| Case | Expected | Result |
|---|---|---|
| Never answers | one call waits at most 1.5 s, then nobody asks for 10 s | 1,525 ms, then 0 ms. **Before: no end** (stopped watching at 15 s) |
| Refuses | no waiting | 6 ms, then 0 |
| Comes back | used again after the pause | PASS |
| Wiped by a restart | sign-in starts again, nothing wrong accepted | PASS |
| Sign-in number used twice | refused | PASS |
| Nonsense stored | dropped | PASS |
| Limits while away | counted on this server | PASS |
| Battle settled while Redis hangs | settled, paid and kept once; no waiting | PASS (PostgreSQL) |
| Four settlers at once, two servers | one settlement, one replay, purse unchanged by a further run | PASS (PostgreSQL) |
| Map read | does not touch Redis | PASS (PostgreSQL) |

Run: `server/services/redis.failure.spec.ts`, `server/storage/snapshot.db.spec.ts`, `script/redisWitness.ts`.
**Not tested:** a real Upstash database, a slow network to it, two real server machines.
