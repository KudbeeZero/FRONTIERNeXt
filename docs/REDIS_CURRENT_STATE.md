# What Redis does in FRONTIER today (2026-12-29)

**Read in the code, not assumed.** Client: `server/services/redis.ts` (Upstash over HTTPS), switched on by two environment values.
The private alpha has neither, so there **Redis does nothing at all**, and the game is complete without it.

| Purpose | With Redis | Without | Lost if Redis is wiped |
|---|---|---|---|
| One-time wallet sign-in number | shared, 5 min | this server's memory | an open sign-in starts again |
| Sign-in and lookup limits | shared counters | this server's memory | counting starts again |
| World event feed | 2,000 newest, 24 h; read once at start | memory, empty after a restart | older feed lines |
| Battle replay, quick copy | 24 h | from PostgreSQL | nothing |
| Waiting list | list and counter | memory: **lost at restart** | the list. The only thing here with no other copy; not part of the game |

**Not in Redis:** world state, sessions (signed tokens), who is online, live battles, notifications, market, rankings, job queues.
Queues and locks are PostgreSQL rows. No value from Redis decides land, balances, battles or purchases; `redis.failure.spec.ts` holds the list of
files that may read it and fails when one is added.

**Corrected in `7799273`.** The client had no time limit: with a Redis that accepts and never answers, a sign-in waited without end. And every full
read of the map asked Redis for a plot animation per owned plot, though no code writes one. The read is gone.
