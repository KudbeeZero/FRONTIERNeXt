# Frontier settle() against the Continuum engine (`frontier-reconstruct/1`)

## Read this first

- **With exact fractions and real millisecond times, the engine and Frontier's rules agree.** 200 of 200 cases, 1,200 of 1,200
  quantities equal as fractions, including 80 constructions completing inside the window and 64 power-short bases.
- **This is correctness, not speed.** No speed comparison was made, and nothing here shows Continuum is faster than Frontier.
- **Rates are tested by near-empty stores.** Only 49 of the 200 cases end with a store still filling (a full store hides a rate
  error), so 60 near-empty cases were added: 60 of 60 processed, 360 of 360 quantities equal, 0 inputs different
  (`reconstruct-exact-a21485d-near-empty`).
- **Settlement is a small part of a real request.** `settle()` costs about 1.35 us per base for any window length, about 6% of a
  2,000-base map read (measured by the lead, Pilot 02). Even a free settlement could save only about that 6%.
- **Many events in one window agree too:** 320 of 320 timelines (`/3`, below). Ownership changes are not compared.

## Exact comparison (`continuum-territory-input/2`)

The lead ran the 200 cases of `experiments.ts` (app commit `2f6e645`) at engine SHA
`a21485d4fb705c1c5f99f7bab6790bd5cddebf85`. Results are in `FRONTIER_EVIDENCE/reconstruct-exact-a21485d`,
`MANIFEST.sha256` = `ce9871178418d9844733796c6206e8b40ab92c9c93c20dc692fea44a7e0a0dcd` (all files match).

`exactCheck.ts` holds each engine fraction against `oracle.ts`, an event-ordered statement of `settle()`'s rule in exact
rationals, and rebuilds the engine input from the case alone. **0 quantities unequal and 0 inputs different.** No tolerance.

Against Frontier's float64 the lead reports 1,093 of 1,200 quantities equal and a largest difference of 2.8e-13 (2.48 ulp).

## Many events on one territory (`continuum-territory-input/3`)

`timeline.ts` has 320 seeded timelines (6,595 events, 2 to 40 each) and one invalid input per refusal code.
`timelineRef.ts` is the exact answer, event by event, with produced, collected and overflow computed separately; every case
conserves `start + produced = stock + collected + overflow` and answers the same when the window is split. 303 cases end with
a store still filling (1,172 stores); 51 reach a cap (155 stores, so 1,445 of 1,600 never do). In 32 cases a store grows again
after its cap was raised (91 stores).

The lead ran them at engine `c2abe71084c2a9af52cc788b984be0384e25eea5` (`FRONTIER_EVIDENCE/continuum-timeline/run-c2abe71-02bb46f`,
`MANIFEST.sha256` = `fb886618ea2b2bb9b2951814b21b27e0b09109982f8a370b2993c430fbafdbf8`): **320 of 320 equal** in state, totals
and rolls (`timelineCheck.ts`), and every resource balances. 9 of 10 invalid inputs got the expected code. The tenth was my
error: a 401-digit stock is exact and was rightly processed (its output equals the reference). The magnitude case now uses a
rate; **the engine has not run the corrected one.**

The same timelines on Frontier's float64 functions: 1,758 quantities differ from the exact value by rounding only, 162 are
equal, none diverge, and no collection or roll count differs by a whole unit.

## How a difference is classified

`EXACT`, `FLOAT_REPRESENTATION`, `RULE_DIVERGENCE`, `UNEXPLAINED` (`attribute.ts`). Representation means the candidate's
nearest float64 is Frontier's, or the candidate equals the exact oracle and Frontier is within the forward error bound of its
own float operations. Being close is not enough: an injected 1e-9 of iron is a divergence. Where there is no exact reference
(two Frontier replays), a differing number is `UNEXPLAINED`.

## Why 48 of 120 could not run on the old `/1` input

`/1` holds rates as whole micro-units per day, on an hour grid. Across the 48 refused cases (`units.ts`):

| Hardest cause in the case | Cases | Offending rates | Example |
|---|---|---|---|
| Float noise: the exact rate fits, its float64 does not | 31 | 106 | research 5/3 per minute |
| Non-terminating: no finite number of micro-units a day | 17 | 110 | iron 744/325 per minute |

No case needed only a finer scale. `/2` takes rates as fractions per millisecond, which removes both causes without rounding.

## Earlier `/1` run

120 dormant cases at engine `948971849f6c0887d0b370737b510e94893f962d`
(`reconstruct-bench-engine-79b1c43-r2`; the first folder is invalid): 36 exact, 36 float representation, 48 unsupported,
0 divergence, 0 unexplained under the current rule.

## Scheduling fixture (research only)

`scheduler.ts` fixes a contract and its tests; it is not wired to the server. Events are ordered by time, kind rank, then id.
A redelivered id is ignored; the same id with other content is a conflict. A late event replays from a checkpoint, or is
refused as `too-late`. Nothing is rewound past an event marked irreversible (a paid reward cannot be taken back). One wake
applies a bounded number of events and defers the rest. Hot/cold mode has two thresholds and a minimum dwell, and does not
change results. Limits: ids are remembered without bound, nothing is persisted, and no cost was measured.

## Yield and biome changes without settling

Found by reading code here; the lead reports it confirmed on Postgres, with nine live paths (yield and mine upgrades, orbital
events, data centre build, sabotage and its end, narrative boost, biome change by terraform). Each changes terrain without
settling territory bases first, so the next `settle()` applies the new value to the whole unsettled period. The lead's fix is on
`fix/settle-before-rate-change` (not merged). The `/3` timelines assume the correct rule: settle first, then change.

## Frontier side (synthetic territories, one machine)

45 cells: sparse, mixed, dense; 0h, 1h, 24h, 7d, 30d; 100, 1,000, 5,000 territories. Seed 1, 20 repetitions, app commit
`7231e8a4f6a8b999ed51138120f74408479136ff`, i7-6700HQ (8 threads), Node 24. Recordings in
`FRONTIER_EVIDENCE/continuum-reconstruct`, each with a CPU load sample every 30 s beside it:

| Run | Load mean / max | Use | `recording.json` sha256 |
|---|---|---|---|
| `frontier-side-7231e8a` | 47% / 76% | quoted below | `dab0bddff87ece8a29c5cad9ec36664a3985679b23870302f95c28a8975b3432` |
| `frontier-side-7231e8a-run2` | 70% / 100% | disturbed, not quoted | `093364d64f09a9088234c41e29927fc1163e8b8c23c3d00ad15fe16c05e01b21` |
| `frontier-side-7231e8a-run3` | 35% / 65% | repeat of run 1 | `6a21567bfecd3e47c804b0de721666ff220d5e7392528d7df7c7506dda747128` |

**The machine was not idle.** Other processes were running, including the lead's small database tests. Across the 32 cells above
0 h, run 3 / run 1 has a median of 0.94 (reads) and 0.97 (events), but single cells vary from 0.5 to 1.6 times. Read these as
order of magnitude, not as figures to two places. Run 2 was 1.7 times slower at the median.

- A read (one `settle()` from the stored row), above 0 h: median per cell 1.2 to 4.5 us in run 1 (typical 1.7) and 1.3 to 2.5 us in
  run 3. It does not grow with the length of the absence.
- Replaying a whole timeline (event processing, which the game pays at each event, not at read) grows with events: about
  1.5 ms per mixed territory and 12 ms per dense one over 30 days.
- Four dense cells were skipped by the 1.5 million event bound. Dense 30 d timelines are cut at 2,000 events per territory.
- A restart from the serialised state mid-way ended identical in 100 of 100 checked cases per cell (no database involved).
- Settling hourly instead of once stayed within float64 rounding of the exact rules, with no divergence.
- No CPU figures: the windows are below the resolution of the Windows process timer.
- Redelivered events: the harness applies an event id once. This does not test a protection in the game.
- Persistence time and database operations: not measured. **No engine timing was taken, so there is no comparison.**

## Run it

```
node node_modules/tsx/dist/cli.mjs script/reconstruct-bench/run.ts <folder outside the repo> --sizes 100,1000,5000 --repeat 20 \
  --engine-results <folder of lab-<id>.json>
node node_modules/tsx/dist/cli.mjs script/reconstruct-bench/exactCheck.ts <folder holding runs/<id>.json> [near-empty]
```

Check `~/.frontier/verify.lock` before timing. Neither command starts or locates the engine; its holder runs the cases and
returns the files.

## Not built

The Lab page for these results, engine timings, and engine runs with player events.
