# Base mining: rare minerals and loot boxes

Rare minerals (Xenorite, Void Shard, Plasma Core, Dark Matter) and loot boxes used to drop only from the per-plot **Mine** click. They now drop when you collect from a **base that has a Mine**. Code: `shared/baseRewards.ts`, `server/territory/service.ts` (`collect`), stores in `server/territory/`.

## Rules
- **Progress comes from productive Mine time only.** A powered Mine whose iron or crystal store still has room earns progress; a full or unpowered Mine earns none. One roll per 10 productive minutes, whatever the Mine level (upgrading raises output, never the number of rolls).
- **Collecting never creates progress**, so many tiny collections add nothing.
- **Nothing is paid for an empty collection**, for a base without a Mine, or for legacy balances: a roll needs iron, fuel or crystal moved by that collection from that base.
- **Banked progress is capped** at 6 rolls (one hour of productive mining). Fractions are kept between collections (a small float tolerance keeps whole rolls from being lost to rounding).
- **Idempotent and restart-safe:** the spend of progress, the base state, the resource transfer, the vault and loot-box writes and the history row happen in one database transaction under the player's row lock. A retry or a concurrent request finds nothing left to pay. Progress lives in `territory_bases.reward_progress`.
- **Server-authoritative:** the server rolls (its own random source); the client only displays the result.
- **History:** `territory_rewards` (one row per paying collection: rolls, minerals, loot boxes, and what the collection moved). Memory store has the same log.
- **Limits:** the unopened loot-box cap (20) and the per-mineral vault cap (50) apply; the reported grant is clamped to the room the player has, so what is shown is what is stored.
- **Full vault and loot-box inventory never burn progress:** if the player can store no drop at all, nothing is rolled and the banked progress (max 6 rolls) is kept for the next collection.
- **Storage matters:** progress only accrues while the iron or crystal store has room. A level-1 base holds about 5 minutes of Mine output, so collect regularly (or build a Warehouse / upgrade the Headquarters) to earn rolls; collecting less often wastes production time, never the reward cap.
- A captured base starts at zero progress for its new owner.

## Issuance: before and after (per plot, per hour)
Old: best case, one click every 5-minute cooldown (12 rolls/hour, only while the player is clicking). New: ceiling for a Mine that produces non-stop (6 rolls/hour). Base mining is passive, so matching the old ceiling would have raised supply for the typical player; the pace is therefore **half** the old best case.

| Biome | Old best case: rare minerals/h | New ceiling: rare minerals/h |
|---|---|---|
| volcanic | 1.56 | 0.78 |
| mountain | 0.84 | 0.42 |
| forest | 0.72 | 0.36 |
| desert | 0.96 | 0.48 |
| tundra | 0.84 | 0.42 |
| swamp | 0.60 | 0.30 |
| plains | 0.24 | 0.12 |
| water | 0.48 | 0.24 |

Loot boxes (common tier, 3% per roll): old best case 0.36 per plot-hour, new ceiling 0.18.

`shared/baseRewards.spec.ts` asserts the new ceiling is exactly half the old best case for every biome. The pace is one constant (`REWARD_ROLL_MINUTES`) if the owner wants to tune it.

## Not changed here
The per-plot Mine button and `/api/actions/mine` still exist; they are retired in a later PR. No token (ASCEND), chain or ASA code is involved.
