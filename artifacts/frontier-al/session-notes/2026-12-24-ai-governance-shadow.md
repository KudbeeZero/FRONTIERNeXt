# 2026-12-24 — AI-01: shadow-mode wiring of the AI governance rules (counts and logs; changes nothing)

## Scope
Evaluate the candidate rules in `shared/aiGovernance.ts` against every real AI attack and expansion, count and log what they WOULD have said, and never act on it. One flag, `AI_GOVERNANCE_SHADOW=1`, default off. No migration, no new table, no hosted database, no funds, ASA or ASCEND. The persistent game's economic parameters are unchanged.

## What is in it
- `SUBPLOT_TARGET` (first in `RULE_ORDER`): an AI may never target a subplot, whatever the flags. `target.kind` is now a required field of `authorizeAttack`'s input. The engine itself has no subplot path (it reads and attacks whole parcels), and a test pins that.
- `server/storage/ai-governance-shadow.ts` (new): the shadow. `ShadowTurn.checkAttack` / `checkExpand` build the rule input from what the engine knows and from read-only lookups of the human target (faction membership read at the time of the attack, first and latest game event, battles against that human). Counters per first reason, per failing rule and per faction; one structured `[ai-governance-shadow]` JSON line per would-be denial (parcel id, faction, rule, every failing rule; never a player id or name); a summary line every 10 minutes; the shadow times its own calls (`shadowTime`).
- `ai-engine.ts`: guarded hooks only (`ctx.shadow` is `null` when the flag is off): a check before each attack that is about to launch, a note after a launch, a check before an expansion's purchase, a note after it, and the summary line.
- Policy under test: territory `humanFirst` (6 a day, 2 h apart, caps, 50% human reserve); military with human protection ON and the Officer rule OFF (no Officer system exists, so availability cannot be judged).
- `ENV_VARS.md`: `AI_GOVERNANCE_SHADOW`, `AI_GOVERNANCE_SHADOW_LOG_WINDOW_MS` (optional throttle, default 0 = every denial), `AI_GOVERNANCE_SHADOW_FACTS_TIMEOUT_MS` (default 1500).

## Guarantees and how each is tested
- Flag off is identical: the same scene run off and on gives identical attacks, purchases, upgrades, database updates, events and `Math.random` call count (`ai-engine.spec.ts`). With the flag off no counter moves and no line is written. The 38 existing engine tests run unmodified.
- Never blocks or changes an action: an injected defect that makes the shadow block an attack, one that forgets to record an expansion, one that draws a random number and one that switches human protection off were each caught by a failing test.
- Never throws into the AI turn: a failing or hanging human lookup is abandoned after the timeout, the human-only rules are skipped for that attack and counted as `humanFactsUnavailable`; a throwing log sink and an unreadable world are tolerated.
- No new randomness: a test spies on `Math.random`, and the source is scanned.
- Real Postgres: `ai-governance-shadow.db.spec.ts` (5 tests, real schema) proves the lookups read the right rows, read membership fresh, never read another human's rows and write nothing. Three injected query defects were caught.

## Local shadow run (disposable copy of the playtest database; the live game was only dumped)
A read-only `pg_dump` of the owner's local playtest database was restored into a private Postgres, and this branch's server ran on it with `AI_ENABLED=true`, a 30 s AI tick and the flag ON, next to a flag-OFF control from the same dump. 28 minutes, about 55 ticks each. No chain environment was passed, so no transaction was possible. Both labs are stopped and the dump copy deleted. Evidence: `C:\Users\domin\Downloads\testLM\FRONTIER_EVIDENCE\ai-governance-shadow\lab\`.

| | shadow ON | control OFF |
|---|---:|---:|
| AI battles launched | 17 | 18 |
| AI plots (NEXUS-7 / SPECTRE / VANGUARD / KRONOS) | 1,177 / 1,107 / 163 / 100 | 1,187 / 1,108 / 165 / 98 |
| mean AI tick (slow-query lines) | 432 ms | 471 ms |
| unhandled errors in the server log | 0 | 0 |

Shadow cost: 39 calls, 213 ms in total, 131 ms for the slowest (the first human lookup, which includes the one-off first-seen scan of `game_events`); `errors` 0, `humanFactsUnavailable` 0.

Would-be denials (denial lines for the whole run; "evaluated" and "allowed" are from the last 10-minute summary, 21:50):
- Attacks: 17 denied. SPECTRE 13 `FACTION_IN_FLIGHT_CAP` (6 of its attacks were pending when I looked; the candidate allows one at a time). NEXUS-7 4, all on the two human accounts I seeded beside it: `NEW_PLAYER_SHIELD`, `FACTION_IN_FLIGHT_CAP`, `LAST_PLOT`, `AFFILIATED_TARGET` (plus `HUMAN_COOLDOWN` and `OFFLINE_TARGET` behind them).
- Expansions: 34 denied: `SPACING` 33 (VANGUARD 18, NEXUS-7 10, KRONOS 4, SPECTRE 1), `CANNOT_AFFORD` 1. At the 21:50 summary 28 were evaluated and 3 would be allowed (consistent with one first purchase per faction; memory starts empty). Today's engine buys roughly every 2 to 4 minutes per faction; the owner pacing is one every 2 hours.

Lab setup, stated plainly: in the first 12 minutes no AI attack touched a human, because NEXUS-7 is sitting on a 3.3-hour attack cooldown and a morale debuff in the saved playtest world. To exercise the human path I cleared that cooldown, and gave two human accounts three weak plots each beside NEXUS-7, in the disposable copy only. So the four NEXUS-7 human-target lines show the rules working on real rows; they say nothing about how often the live AI attacks humans.

Real-data finding: the Commander account (OwnerTest, 15 plots) has joined NEXUS-7, so under this rule NEXUS-7 may never attack it. The historical 89 NEXUS-7 attacks on that account would all have been refused.

## Not covered, so do not over-read the counts
- Short run, one world state. "Last seen" is the latest game event in 10 minutes (no presence column); account age is the first game event. Pacing memory is per process and empty at start, so spacing and daily-limit denials are under-counted at first.
- Officer availability is not evaluated. Recovery re-founding is not an expansion and is not evaluated. Reconquest attacks are evaluated (they share `launchAttack`).
- A shadow check is not a commit: it does not make launch atomic, add a tick lock or close the AI path in `deployAttack` or the dev `enemy` tool. Those remain AI-01's wiring for activation and need owner approval for any migration.
- An abandoned lookup keeps running in the database after the shadow stops waiting; it is at most four small queries per human per tick, and the first-seen scan is once per human per process.

## Next
Decide the numbers from this run (owner), then the activation unit: atomic authorization with a durable cooldown and in-flight counter (additive migration, owner approval), still behind a flag with a rollback.
