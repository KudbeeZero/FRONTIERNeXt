# Project Continuum — Local Pilot 01: Territory Mathematical Engine Lab

**Owner direction (2026-12-25):** make the first experiment an actual use of the preserved Continuum mathematical engine, alongside FRONTIER's existing territory computation. This supersedes viewport optimization as the first pilot. The map optimization is separately preserved as [Pilot 02](./CONTINUUM_VIEWPORT_PILOT.md).

**Status:** integration proposal only. No code is implemented, no private research is published, and live or local performance is not yet verified.

## 1. What Continuum is and why test it

Continuum investigates computing the evolution of persistent state from elapsed time, an initial snapshot and relevant events, instead of iterating over every entity at fixed intervals. It can potentially reduce database, compute and network workloads, especially when most of the world is dormant. A mathematically correct simulation under synthetic workloads does not by itself prove novelty, game performance, production readiness, or a new scientific discipline. Preserve the owner's confidential research and distinguish experiments from implementation. Do not claim a private prototype has been integrated until the actual preserved engine runs against FRONTIER's current semantics.

Pilot 01 asks: **Can the actual Continuum engine reconstruct one developed territory's production and construction over simulated time, matching the game's existing reference exactly where the semantics match?** The owner gets a local, visible side-by-side comparison, not a system that changes real game state. The first trial intentionally does not seek a whole-planet speedup.

## 2. Verified current FRONTIER reference

Read current main again before implementing. On main `a0d0104`, the game already has settle-on-read:
- `artifacts/frontier-al/shared/territory.ts:152` exports pure `settle(state, terrain, now)`, using the server clock and splitting a construction completion into old/new rate intervals. `produce` uses elapsed minutes, power efficiency, capacity, preserves already-stored amounts above the cap, and tracks fractional stock and productive Mine reward progress.
- `server/territory/service.ts` uses `stateFor` and `settle` in `viewOf`. **Do not call `getOverview` as a read-only comparator:** it can adopt a captured base via `store.mutate` (lines 86–90). Never call real collect, build, claim, battle, reward-roll or mint handlers.
- Existing `shared/territory.spec.ts` verifies offline production. The Frontier reference is already efficient; a simulated per-tick implementation is a useful third reference for science, NOT a baseline for claiming an improvement over the actual game.

## 3. Provenance and boundaries

Before integration Claude 1 must verify the existing private research repository and latest available committed/bundled engine in the owner's designated private workspace. The preserved Directive 007 snapshot was reported to include unfinished research; validate the actual source, test suite, tree/commit, and whether a later completed baseline exists. Do not assume the latest backup is the intended executable or repair missing portions by inventing an imitation. Use the preserved engine's real runtime/mode(s), expose version/source SHA and adapter mapping locally. If it is unavailable, stop that part and report exactly what is missing; complete independent fixture and UI work. The source and confidential results remain private, not committed to the application repository. An application-local, sanitized interface, fixtures, harness and UI may enter the app PR. The engine stays local in its existing private workspace; connect using an explicitly configured read-only adapter with no secrets or arbitrary user-provided executable paths, and no production runtime dependency. No new clone/worktree, network service, expense, schema migration or provider call.

**Actual full engine vs selected workload:** execute the real preserved engine core, not a rewritten subset or mocked output presented as proof. This pilot supplies a bounded workload (one territory) and uses the appropriate supported modes. It does not activate all engine features, simulate financial settlement, or claim unsupported game events work. Additional engine modes may run on the same fixture only if supported and explicitly identified.

## 4. One coherent PR, three parallel work packages

Follow [PR_RULES.md](./PR_RULES.md) and the [agent operating model](./AGENT_TEAM_OPERATING_MODEL.md). Claude 1 is the lead and sole integration/merge owner. The docs branch needs to land through established review when a slot is available; no third independent PR without owner authorization. Start read-only preparation while waiting, without interrupting existing work.

| Agent | Assignment | Writes (exact paths to be assigned by lead before edits) |
|---|---|---|
| Claude 1 / Opus | Pin common base and engine source, design sanitized fixture schema + adapter, call actual private engine and official pure reference, compare results; own server/harness and integration | assigned isolated developer harness, shared types/fixtures, server-only adapter and tests |
| Claude 2 / Sonnet | Local developer-facing side-by-side Territory Lab panel, time controls, visible result and discrepancy details; use agreed dev-only result contract | assigned local/dev client panel and UI tests, no changes to economy or other routes |
| Kilo / Mercury | Independent reproducibility and parity/performance QA, edge-case fixtures and real local browser evidence; compare against current real reference | evidence in existing private/approved folders, explicitly assigned test files only |

Lead freezes interfaces, named branch and file ownership, timestamps and read-only constraints before parallel edits. All agents reuse their existing workspaces; no shared checkout changes or unscheduled service restarts. Contributors hand off committed SHAs and focused/quick checks; Claude 1 integrates one PR and runs combined full verification once under the machine lock. No paid CI dispatch for a routine feature; mandatory gates stay intact.

## 5. Build the smallest scientifically useful test

A. **Fixture:** snapshot one disposable developed base as structured data: opaque synthetic identity, terrain, all five resource stocks (iron/fuel/crystal/food/research), building levels, yield modifier, power, capacity, construction deadline, accruedAt, rewardProgress and only supported recorded events. Use an existing local disposable database or synthetic fixture isolated from the playtest DB; no live owner or hosted data, keys, wallet or transactions. Record input hash, fixed UTC t0, exact target timestamps and engine/app SHAs.

B. **Reference:** run actual Frontier pure `settle` against deep copies and authoritative terrain/rates. When a transition changes supported rules inside an interval, settle immediately before it, apply only the known permitted fixture transition, then settle through the next interval. Explicitly document which events current Frontier supports; a hypothetical production interruption that has no corresponding authoritative rule is a *research-only* case, not equivalence proof. No source rewrites to make reference agree. Obtain a simple sequential oracle for independently supported semantics if useful, but label it synthetic.

C. **Continuation:** run the actual preserved Continuum engine with the same immutable inputs and event times (including canonical ordering). The bridge translates units and semantics explicitly; it never reads or writes live DB, calls game mutation routes, accepts arbitrary commands or starts background work. Return versioned results, elapsed time and work counters. Preserve raw output for local evidence. If either engine lacks a semantic, mark UNSUPPORTED; do not silently coerce or substitute. Equal time, same order, repeat inputs; no real waits, no time-travel change to the local game clock.

D. **Scenarios:** 0 elapsed; 1 hour; 24 hours; 7 days; 30 days; construction before/exactly at/after deadline; power shortfall and restoration where supported by authoritative rules or fixture transitions; zero rate, near full, already above cap, cap saturation, fractional residual, terrain/yield differences; productive Mine progress, repeat same t, split calls vs single call where semantics imply equality, snapshot/restart and replay. Record unsupported events separately. Test an intentionally injected mismatch, stale/unknown engine source, and missing private engine to verify the UI reports failure/unavailable rather than fake green.

E. **Comparison:** compare all relevant raw state, every resource, buildings, construction timestamps, accrual timestamp and rewardProgress, expected state transitions and supported events. Frontier uses floating-point fractions while research may use exact integer micro-units; document representation and conversion, compare exact authoritative canonical quantities at a pre-agreed precision, report every residual and raw rounding delta. No arbitrary tolerance to hide a mismatch, no rewarding/crediting/rolling a real collection. If exact parity at agreed semantics cannot be demonstrated, show divergent cases and do not enable. Preserve deterministic input/output hashes, event order, mismatch list, environment, clocks and app/engine revisions. Compare replay output at the same event boundary and restart from a checkpoint in disposable local scratch.

F. **Measure:** repeat both on same fixture, warm/cold separately, same hardware and concurrency conditions; separate engine compute time from serialization/adapter overhead and local database read, record p50/p95 distributions, allocations/memory, DB query/rows/bytes and end-to-end developer panel time. Show work not done when dormant, but do not expect the prior synthetic 753× ratio against the already lazy production reference. For one base timing may be below noise or the adapter slower; report honestly, no scale claim from a single entity. If equivalence holds, later run region/planet scale against independent synthetic fixtures before claiming savings.

## 6. Owner-visible lab

Default disabled (`CONTINUUM_LOCAL_LAB`, proposed flag) and **explicitly LOCAL dev only**; no production route or UI can be enabled by a client flag. Use an isolated lead-owned local preview or private harness; integrate a clearly marked "Continuum Lab – Simulation, no real resources" dev panel only in authorized local mode. If a server route is necessary, make it local/dev guarded, read-only and restricted to allowlisted synthetic fixture IDs, with bounded inputs/requests and no private source/output disclosure. No new paid infrastructure. The player chooses a fixed disposable territory and 1h/24h/7d/30d scenario, clicks Compare, sees:
- Frontier reference vs Continuum: stock/resources, building levels, construction status and reward progress.
- Exact-match / discrepancy / unsupported / unavailable verdict, with field differences.
- Engine compute and total comparison timings, DB work, source version and replay status.
- "Results are simulated; your actual inventory and world remain unchanged."

Use existing approved dev mode; no simulated result ever overwrites the regular HUD or production data. Run both desktop/mobile browser tests, record screenshots and actual local URL/route. If active sessions use :5000, use a designated preview port or coordinate a restart; do not kill processes or rebuild another agent's output. Never refresh genuine player resources from this lab.

## 7. Exit gate and next decision

PASS requires the real preserved engine invoked with pinned source; identical authoritative supported state for every agreed case (no hidden rounding or unsupported case counted green); stable replay/restart and no mutation of fixture source or underlying game; negative tests showing mismatches/unavailable visibly fail; benchmark report with actual observed numbers and limitations; browser proof on local development only; clean combined exact-head gate and relevant reviews. No claim of faster gameplay if only pure compute improved. If engine unavailable or incompatible, report BLOCKED and do not invent a result.

Claude 1 reports PLAY (short local walkthrough), SEE (before/after values/screenshots and timings), RELIABILITY (exact app and engine SHAs, fixture hashes, focus/full tests, parity and gaps), and a recommendation on whether to advance. No switch to authoritative game processing. The next step is a multi-territory/region synthetic shadow run if parity holds, alongside [the separately scoped viewport read optimization](./CONTINUUM_VIEWPORT_PILOT.md) if useful. Owner approval required for engine activation, live economic writes, migrations, disclosure of proprietary source, production or MainNet. Private research stays private. Neither this test nor its benchmark proves a new scientific field.

## Density and MCP follow-up

After single-territory parity, use the [wake / cost / drift density benchmark](./CONTINUUM_DENSITY_BENCHMARK.md) to measure sparse, mixed and dense workloads, test mode switching and budget rather than treating dense activity as failure. The [Continuum MCP plan](./CONTINUUM_MCP_PLAN.md) provides a local, gated interface for all agents to read the same sanitized run results and, only after verification, request bounded synthetic experiments. The MCP layer must not block this pilot or mutate authoritative game state.
