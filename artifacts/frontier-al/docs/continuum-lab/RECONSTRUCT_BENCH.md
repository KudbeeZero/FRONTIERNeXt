# Frontier settle() against the Continuum engine (`frontier-reconstruct/1`)

## Read this first

- **No construction completion was compared.** Real build timers never end on the hour grid the engine requires.
- **Power shortages are mostly untested:** only 8 of 38 power-short cases were covered. Coverage overall is 72 of 120.
- **Settlement is a small part of a real request.** `settle()` costs about 1.35 us per base for any window length, about 6% of a
  2,000-base map read (measured by the lead, Pilot 02). Even a free settlement could save only about that 6%, so a large ratio
  between two settlement engines would mislead.
- **No speed comparison was made.** The engine results here were produced by four processes in parallel, and the engine starts one
  process per case (about 300 ms). Their timings are not used.
- **Nothing here shows Continuum is faster than Frontier.** Pilot 01's single local runs had the engine's own compute at 3 to 5 ms
  per territory against about 0.1 ms for `settle()`, before process start-up.
- **The engine cannot yet express most of the game:** no player events, no construction off the hour grid (so no real construction
  timer), and no rate that is not exact in micro-units per day.

## Correctness on supported cases

120 seeded synthetic cases (30 each at 1h, 24h, 7d, 30d), all dormant sparse territories inside the engine's declared limits
(`experiments.ts`, code commit `79b1c43`). The lead ran them at engine SHA `948971849f6c0887d0b370737b510e94893f962d`; results in
`FRONTIER_EVIDENCE/reconstruct-bench-engine-79b1c43-r2`, `MANIFEST.sha256` =
`3cfe20bb89bde9acaac3a2ff0da970b3604568a1140b8fb87a820edb01d6294e` (all 120 files match it). The first folder is invalid
(wrong engine entry file) and is not used.

Every file was accepted by `compare.ts`: same input hash, same `settle()` reference as computed here, pinned engine.

| Result | Cases |
|---|---|
| Exactly equal | 36 |
| Differ only by rounding to the same float64 | 34 |
| Differ by float accumulation beyond that | 2 |
| **Rule divergence** | **0** |
| Unsupported by the engine | 48 |

Coverage is **72 of 120**. The lab's own statuses are 36 PASS, 36 MISMATCH, 48 UNSUPPORTED, with 38 differences: 36 numeric
`sameFloat64`, 1 other numeric (`stock.iron`, -3.2e-14) and 1 semantic (`rewardProgress` 10597/2044, whose nearest float64 is
Frontier's). Largest numeric residual 4.55e-14.

All 48 unsupported cases are rates with no exact value in micro-units per day. 30 of them are power-short bases and 18 are fully
powered. Of 38 power-short cases only 8 were covered.

**Not compared at all**

- **Construction completions: none.** Every generated timer ends within 240 s of the start, which is never on the hour grid.
- Player events (build, collect) and their history.
- Ownership changes. No territory settlement changes ownership.
- Reward payouts (rolls, minerals, loot boxes). Only reward progress was compared.
- 0 h windows, and any base that was not dormant.

A `rewardProgress` fraction counts as accumulation only when it is within 1e-9 (relative) of Frontier's double; otherwise it is a
divergence. The one such case here is within it.

## Frontier side (synthetic territories, one machine)

45 cells: sparse, mixed, dense; 0h, 1h, 24h, 7d, 30d; 100, 1,000, 5,000 territories. Recording
`FRONTIER_EVIDENCE/continuum-reconstruct/frontier-side-ee3e66b/recording.json`, seed 1, 20 repetitions, i7-6700HQ, Node 24.

**The timings are provisional.** A `verify:full` run was using the machine at the same time. Its CPU figures are also unusable for
small fleets (Windows timer resolution). A clean re-recording is pending.

- A read (one `settle()` from the stored row): median about 1 to 4.5 us per territory for every density and horizon above 0 h. It does
  not grow with the length of the absence.
- Replaying a whole timeline (event processing, which the game pays at each event, not at read) grows with events: up to about 10 ms
  per dense territory over 7 or 30 days.
- Seven dense cells were skipped by the 1.5 million event bound. Dense 30 d timelines are cut at 2,000 events per territory.
- A restart from the serialised state mid-way ended identical in every checked case (no database was exercised).
- Settling hourly instead of once gave representation-only differences in 5 to 7% of 24 h cases and no divergence.
- Redelivered events: the harness applies an event id once. This does not test a protection in the game.
- Persistence time and database operations: not measured.

## Run it

```
node node_modules/tsx/dist/cli.mjs script/reconstruct-bench/run.ts <folder outside the repo> --sizes 100,1000,5000 --repeat 20 \
  --engine-results <folder of lab-<id>.json>
```

Check `~/.frontier/verify.lock` first. The runner never starts or locates the engine; its holder runs `runExperiment` over
`RECONSTRUCT_EXPERIMENTS` and returns the files.

## Not built

The adaptive scheduler experiment (on hold by the lead), the Lab page for these results, and density sweeps of the engine side: with
no event support there is no density to sweep.
