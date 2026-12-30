# Battle Engine V2: design and experiment (2026-12-29)

**Not in the game.** Today's engine compares two strengths once, with chance of up to 10% either way. That is fair and safe, but nothing happens
*during* a battle, so a replay can only stage a scene. V2 would really fight it. `server/research/battleV2` proves the core; a test keeps the game from importing it.

## How it fights
A battle runs in steps of 5 seconds, at most 120. Whole numbers only, one source of chance kept in the state, no clock and no database.

| Phase | Steps | What happens | In the experiment |
|---|---|---|---|
| Deployment | 1 | Troops split into up to five wings | yes |
| Approach | 2-6 | Conditions are drawn: the same draw as today's chance | yes |
| Reconnaissance, detection | 7-9 | Scouts count works; the defender notices | yes |
| Defensive fire, weapons | 10-13, then while the shield stands | Both sides fire at once, losses follow strength | yes |
| Officer decisions | any | press, hold, focus on works, retreat; from their step on | yes, no officer bonus |
| Positioning, breach | after the shield | Works fall one by one, then the wall | yes |
| Retreat | when nearly beaten, or ordered | The wings turn back | yes |
| Resolution, aftermath | last | Result; paying stays with the present transaction | result only |

## Measured
| | |
|---|---|
| Same result as today's engine | 1,200 of 1,200 invented battles, strengths 20 to 199 |
| Time, size | 0.8 ms, 59 events, 8 KB before compression |
| Same launch, same battle; continues from any checkpoint | proven |
| A changed record is found, with the step | proven |

The agreement is by design: shields and works are a *part* of the defence the present rules give, not an addition, and chance is the same draw.
It says nothing about fun, or about battles with orders.

## Rules of the design
1. Every battle keeps the name of its rules. Old rules stay readable and are never re-run under new ones.
2. The server alone decides. Orders come with a step in the future and are checked for ownership; a late order is refused.
3. Settlement stays one transaction in PostgreSQL. V2 returns a result and never pays.
4. A checkpoint every 10 steps, so a restarted server goes on where it was.
5. Each side learns only what it may (event field `to`).

## Way into the game
Shadow (fight beside the present engine, compare, throw away) → friendly battles without stakes, behind a switch → owner and Kilo decide.
**Needs your decision before that:** whether orders may change results; how officers count; whether chance stays at 10%; real losses of troops.
None of this has been changed.
