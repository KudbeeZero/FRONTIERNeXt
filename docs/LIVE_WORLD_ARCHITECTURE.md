# The live world: how it works and how it should grow (2026-12-29)

**PostgreSQL is the truth.** Everything else is a copy that may vanish.

```
 action ─► PostgreSQL (transaction) ─► "something changed"
                                             │ at most every 1.5 s
                                             ▼
             one shared copy in memory (server/stateFeed.ts): which rows changed, and when
                    │                               │
                    ▼                               ▼
       /api/game/world: fixed facts,       changes only, filtered for each
       named by content, kept a year       viewer, over the live connection
```

Built and measured earlier ([PR_WORLD_REFRESH.md](./PR_WORLD_REFRESH.md)): one refresh fell from 1,102 to 144 ms, because PostgreSQL sends
a fingerprint per group of 256 plots and then only changed rows. All players share one read.

## Should the world move into Redis?
**No, not with one server.** Memory is faster than any network, and the shared copy already avoids repeated reads. Redis earns its place when a
second server is needed. Then, in this order:

| Step | Redis holds | If it is lost |
|---|---|---|
| 1 | "Something changed" between servers | each server looks by itself every few seconds |
| 2 | Shared sign-in numbers and limits (written already) | memory of each server |
| 3 | Who is online, expiring after 60 s | shown as unknown |
| 4 | Rankings and market lists, 5 to 30 s | read from PostgreSQL |

Never in Redis alone: ownership, balances, purchases, battles, officers, progress. Never decided from Redis: whether something may be bought,
paid or settled. Settlement stays safe through row locks and unique keys in PostgreSQL, whatever Redis does.

**Before a second server:** the background loops (settlement, seasons, clean-up) run in every process. Settlement is proven safe with several at once;
the others are not proven. Give the loops to one server through a PostgreSQL lock first.
