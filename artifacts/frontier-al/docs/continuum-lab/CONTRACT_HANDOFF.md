# Continuum Lab: frozen contract and parallel handoff

Status: **contract frozen 2026-12-25 (`continuum-lab/1`).** The seven TEST FIXTURE runs are synthetic and
labelled. Recorded **experiment** runs (below) come from the actual external engine and are served next to
them, never mixed: every run states its fixture kind and provenance.

## What is frozen

| Item | Where |
|---|---|
| Schema, enums, verdict rule, decimal maths, gate predicate, API paths | `shared/continuumLab.ts` |
| Seven deterministic TEST FIXTURE runs and their expected verdicts | `shared/continuumLabFixtures.ts` |
| Contract tests (44) | `shared/continuumLab.spec.ts` (`test:server` config) |

Rules a reader can rely on:
- Quantities are canonical decimal strings with an explicit `scale`; instants are integer-millisecond strings. Never parse them through `Number` for display.
- A numeric diff carries `rawResidual` = continuum − reference, exact, at the larger scale. A semantic diff carries `semanticReason` and no residual. An unsupported field is a diff of kind `unsupported` and is listed in `unsupported`.
- `evaluateLabRun(raw)` is the only verdict rule. Readers do not recompute it: they display its result.
- **Green (`EXPERIMENTAL_PASS`) requires:**
  - status PASS and fixture kind `experiment`;
  - both sides with `provenance: "real-engine"`, both available, both on the same `appSha`;
  - a continuum `engineSha`;
  - every one of the 14 fields compared and exact, with no diffs and no unsupported fields.

  Anything else that claims PASS is `CONTRACT_VIOLATION`. A missing or fixture-only engine can never be green.
- A `deliberate-test` run evaluates to `TEST_FIXTURE` and must show `LAB_TEST_FIXTURE_LABEL` in every state.

## Interface (local-only, read-only, no compute endpoint)

- `GET /api/dev/continuum/status` → `LabStatus`
- `GET /api/dev/continuum/runs` → `LabRunCatalog`
- `GET /api/dev/continuum/runs/:runId` → `LabRun` (404 for an id not in the catalog)

**Gate:** `continuumLabEnabled` requires all of these:
- `CONTINUUM_LOCAL_LAB=true` (default off);
- `APP_ENV=local`;
- `NODE_ENV` not `production`;
- a loopback request.

It needs no database and no chain. When the gate is off, every lab path answers 404, and the page then shows "Continuum Lab is not enabled on this server". There is no client build flag: the server gate is the authority.

## Fixture ids (stable; tests and QA may hard-code them)

| runId | status | verdict |
|---|---|---|
| `lab-tf-mismatch-iron-24h` | MISMATCH (numeric) | TEST_FIXTURE |
| `lab-tf-semantic-construction-24h` | MISMATCH (numeric + semantic) | TEST_FIXTURE |
| `lab-tf-unsupported-reward-24h` | UNSUPPORTED | TEST_FIXTURE |
| `lab-tf-unavailable-engine-24h` | UNAVAILABLE | TEST_FIXTURE |
| `lab-tf-failed-adapter-24h` | FAILED | TEST_FIXTURE |
| `lab-tf-timeout-24h` | TIMEOUT | TEST_FIXTURE |
| `lab-tf-pass-without-engine-24h` | PASS claimed | CONTRACT_VIOLATION |

## Branches and ownership

- **Base:** `origin/main` `a0d01046fd357aa4453e95a9cca2ae60ce3f5f4c`.
- **Integration branch:** `feat/continuum-lab`. Only Claude 1 merges into it. There will be one integration PR, once a slot is free.
- **Claude 2 contributor branch:** `feat/continuum-lab-ui`, made in Claude 2's existing clone from `origin/feat/continuum-lab` at the frozen commit (no new worktree). Push it; Claude 1 merges it into the integration branch.

| Owner | Exclusive paths (under `artifacts/frontier-al/`) |
|---|---|
| Claude 1 | `shared/continuumLab*.ts` (frozen: changes need `continuum-lab/2`); `server/continuumLab/**`; `script/continuum-lab-preview.ts`; the lab proxy entry in `vite.config.ts`; the lab registration line in `server/routes.ts`; `docs/continuum-lab/**`; the external-engine adapter |
| Claude 2 | `client/src/lib/continuumLab/**` (loader and view model; import the shared contract, never redefine it); `client/src/components/lab/continuum/**` and their tests |
| Claude 2, reserved, coordinated | `client/src/App.tsx`: exactly one lazy import and one `<Route path="/lab/continuum">` before the catch-all route. Nobody else edits `App.tsx` on this branch. Claude 1 reviews the diff. |
| Kilo | No code. A test catalogue and browser evidence against the fixture ids, in the evidence folder `continuum-lab-ui/kilo/` |

The normal HUD and `TerritoryHud` are not touched.

## Preview ports and procedure (the shared game server on :5000 is never restarted)

1. **Claude 1 runs the lab API preview on `127.0.0.1:5110`.** It mounts only the lab router, with the gate on, no database and no chain.
2. **Claude 2 runs Vite on `127.0.0.1:3012`** with `CONTINUUM_LAB_API=http://127.0.0.1:5110`. Vite then proxies `/api/dev/continuum` there and everything else as usual. Port 3010 belongs to another agent and 3011 to Claude 1; do not use either.
3. **Kilo browses `http://127.0.0.1:3012/lab/continuum`** at 1440×900 and 390×844, and starts or stops nothing.
4. **Until the preview exists, Claude 2 tests against the shared fixtures directly.** Import `LAB_TEST_FIXTURE_RUNS` and serve them through a stubbed `fetch`.

## Experiment runs (actual engine, recorded offline)

`script/continuum-lab-record.ts` runs each synthetic base through Frontier's real `settle()` and through
the external engine as a separate process (`CONTINUUM_ENGINE_DIR`, source kept outside this repo). It
writes one JSON per run to `CONTINUUM_LAB_RUNS_DIR`, which must be outside the repo. The lab serves those
files when `CONTINUUM_LAB_RUNS_DIR` is set. There is still no compute endpoint.

| runId | what | result (2026-12-25) |
|---|---|---|
| `lab-ex-constant-rate-1h` | constant-rate production, 1 h | UNSUPPORTED: 13/14 fields exact (all five stocks, zero residual); reward progress not modelled by the engine |
| `lab-ex-cap-saturation-24h` | cap saturation, 24 h | UNSUPPORTED: 13/14 exact, cap applied identically; reward progress not modelled |
| `lab-ex-construction-boundary-24h` | construction completes inside the window | UNSUPPORTED: the engine refuses this semantics today |

- Engine module phase 1 supports only constant rates over whole hours plus the cap.
- The construction boundary and rate changes are added only once both engines share the semantics.
- No run is an `EXPERIMENTAL_PASS` until every contract field matches.
- A field the engine does not report is `UNSUPPORTED`. The panel shows it as UNSUPPORTED, never its placeholder state value.

## Not claimed

- No full experimental PASS: reward progress, construction boundaries and rate changes are not yet modelled by the engine.
- No timing in a fixture is a measurement. Experiment timings are single local runs (one base). They say nothing about scale, and the total includes process start-up.
