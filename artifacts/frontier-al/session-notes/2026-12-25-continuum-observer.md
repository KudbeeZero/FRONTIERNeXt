# Continuum observer: the real local game, watched

Off by default. Local developer servers only (`CONTINUUM_OBSERVE=true`, see `ENV_VARS.md`). It changes no game rule and writes no game data.

## What it does
- PostgreSQL reports each committed change to a base, or to the plot terms it depends on, with its commit time in microseconds. Rolled-back transactions report nothing. Reports arrive in commit order.
- For each change the external engine works out the same history. The inspector (`VITE_CONTINUUM_INSPECTOR=true`) shows both sides, the exact difference and what could explain it.
- `timing` is used only with a named reason and a computed limit. A change that no action reported is shown as `unexplained`.

## Where to look
| File | Role |
|---|---|
| `shared/continuumObserve.ts` | contract `continuum-observe/2` |
| `server/continuumLab/commitFeed.ts` | reports from the database |
| `server/continuumLab/observedTerritory.ts` | one territory, step by step |
| `server/continuumLab/steadyEngine.ts` | time limit, checks, bounded queue, restarts |
| `server/continuumLab/observer.ts` | order, access, routes |

## Measured on disposable local games (480 calls each: 360 actions, 120 reads)
| | off | polling (first version) | commit reports |
|---|---|---|---|
| action p50 / p95, ms | 9.1 / 12.2 | 9.8 / 15.2 | 10.2 / 17.6 |
| idle transactions per second | 0.45 | 1.46 | 0.47 |
| commit until seen, p50 / p95, ms | – | up to 1,000 | 1.0 / 2.2 |
| lost or dropped | – | not counted | 0 of 501 |

Commit reports cost slightly more per action than polling and nothing when idle. They replace polling because of the exact instants. PostgreSQL's processor time varied too much between rounds to compare.

## Known limits
- The reports are three triggers on `territory_bases` and `parcels`, in the observer's own connection. They go when it ends. If PostgreSQL itself is killed while watched, they can remain; they are harmless without a listener, and the next observer removes them.
- `pg_notify` takes a short database-wide lock at commit. That is fine for a local game and one reason this must not run elsewhere.
- After 1,000 events, a lost connection or lost changes, a comparison starts again and says so.

## Found
The known defect (a new rate applied to time already passed) is caught at the exact commit, even 131 ms after a collection. The same session on the repair branch shows no difference. The repair stays on financial hold.
