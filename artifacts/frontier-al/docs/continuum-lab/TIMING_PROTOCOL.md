# Engine vs Frontier timing (`frontier-timing/1`)

Written before any engine timing exists. No result, projection or speedup is claimed here.

## Question

For the same territory, events and horizon, is the engine's compute faster than (a) the game's own functions and (b) the
plainest event queue, and what does the difference come from?

## Workload

`script/reconstruct-bench/timingCases.ts`, export `TIMING_CASES`: 140 synthetic cases, five seeds for each of 0, 2, 8, 32,
128, 512 and 2,000 events at horizons 1h, 24h, 7d and 30d. `input` is the `/3` input; `script` is the same case as game
actions. A case with 0 events is the game's lazy read. `wanted` is the event count used for grouping (actual: at least 90%).

## Systems

| Name | Arithmetic | Input | What it is |
|---|---|---|---|
| `continuum` | exact | `/3` | the engine |
| `queue-exact` | exact | `/3` | `queue.ts`: BigInt over one common denominator. **The like-for-like baseline.** |
| `queue-float` | float64 | `/3` | `queue.ts`: the same loop on doubles |
| `frontier-production` | float64 | `script` | `settle`, `collectStock`, `rollBaseRewards`, rates recomputed from terrain as the game does |

The engine and `queue-exact` share a rounding policy (none). The float64 systems do not: a ratio against them mixes
arithmetic with design and must be labelled so.

## Phases, timed apart

| Field | Contents |
|---|---|
| `startupMs` | process start until ready to time |
| `parseNs` | `JSON.parse` of the input text (stands for transfer; no network is measured) |
| `prepareNs` | building the system's own state from the parsed input (reconstruction) |
| `computeNs` | the run itself, on already prepared state; it must not change that state |
| `serializeNs` | `JSON.stringify` of the output |

Database work: none in any system. Persistence: not measured.

## Method (both sides the same)

- One process per run, one case at a time, nothing in parallel.
- Per phase: warm up and size a batch to at least 2 ms, then 11 samples of nanoseconds per call (`measure` in `timing.ts`).
- At least 3 runs, 5 preferred, alternating Frontier and engine (F1, C1, F2, C2, ...), in one window with no test load.
- Same machine. Record the load beside each run; a disturbed run is repeated and kept.

## Engine file, one per run: `continuum-run<k>.json`

```
{ "schema": "frontier-timing/1", "system": "continuum", "run": k, "sha": "<engine sha>", "startupMs": [...],
  "cases": [ { "id", "events": <wanted>, "horizon", "parseNs": [...], "prepareNs": [...], "computeNs": [...],
               "serializeNs": [...], "output": <continuum-territory-output/3> } ] }
```

## Verdict rule (in `report.ts`, fixed now)

A case counts only if the engine's state, totals and rolls equal `queue-exact`'s as fractions. A case's ratio is engine
median compute over baseline median compute. A run's figure for one event count is the geometric mean over its cases, with a
95% bootstrap interval. **WIN**: every run's interval below 0.9. **LOSS**: every run's above 1.11. **TIE**: every run's
inside. Otherwise, or with fewer than 3 runs, **INCONCLUSIVE**. The report also fits compute = fixed + per event x events for
each system and run, to show which of the two drives a difference.

## Also measured

`scheduler-run<k>.json`: the research scheduler against a plain loop over sorted events, sparse then dense (2,000) then
sparse, ns per event. It is Frontier-side only; the engine has no scheduler to compare.

## For an independent check of the workload

1. Are the 140 cases legal game histories (building limits, construction timers, event order)?
2. Do `queue-exact` and `settle()`-derived results agree on a sample you compute your own way?
3. Is anything here favourable to one side (event mix, stores full or not, repeated milliseconds)?
