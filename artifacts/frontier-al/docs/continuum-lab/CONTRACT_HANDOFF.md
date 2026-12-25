# Continuum Lab: frozen contract and parallel handoff

Status: **contract `continuum-lab/2` (2026-12-25), superseding `continuum-lab/1`.** /2 changes only how numbers are
compared (see "Numeric representation" below) and rejects a difference path reported twice. The seven TEST FIXTURE runs are synthetic and
labelled. Recorded **experiment** runs (below) come from the actual external engine and are served next to
them, never mixed: every run states its fixture kind and provenance.

## What is frozen

| Item | Where |
|---|---|
| Schema, enums, verdict rule, decimal maths, gate predicate, API paths | `shared/continuumLab.ts` |
| Seven deterministic TEST FIXTURE runs and their expected verdicts | `shared/continuumLabFixtures.ts` |
| Contract tests | `shared/continuumLab.spec.ts` (`test:server` config) |
| Trusted recordings (pinned manifest hashes) and the evidence loader | `server/continuumLab/recordedRuns.ts` |

Rules a reader can rely on:
- Quantities are canonical decimal strings with an explicit `scale`; instants are integer-millisecond strings. Never parse them through `Number` for display.
- A numeric diff carries `rawResidual` = continuum − reference, exact, at the larger scale. A semantic diff carries `semanticReason` and no residual. An unsupported field is a diff of kind `unsupported` and is listed in `unsupported`.
- Each compared path appears in `diffs` at most once (/2; Kilo FI 1). A repeat is `CONTRACT_VIOLATION`.
- `evaluateLabRun(raw)` is the only verdict rule. Readers do not recompute it: they display its result.
- **Green (`EXPERIMENTAL_PASS`) requires:**
  - status PASS and fixture kind `experiment`;
  - both sides with `provenance: "real-engine"`, both available, both on the same `appSha`;
  - a continuum `engineSha`;
  - every one of the 14 fields compared and exact, with no diffs and no unsupported fields.

  Anything else that claims PASS is `CONTRACT_VIOLATION`. A missing or fixture-only engine can never be green.
- A `deliberate-test` run evaluates to `TEST_FIXTURE` and must show `LAB_TEST_FIXTURE_LABEL` in every state.

## Numeric representation (continuum-lab/2)

Frontier's `settle()` computes in float64. The engine computes exactly (integer micro-units, exact rationals). /1
wrote a float64 as its shortest round-trip decimal (416.32), which is itself a rounding: it hid the difference between
the double Frontier holds and the number it prints. /2 resolves this explicitly and never rounds a residual away:

1. A reference quantity Frontier holds as a float64 is written as the **exact value of that double** (`float64ExactDecimal`):
   416.32 is `416.31999999999999317878973670303821563720703125`. The contract refuses any float64 reference that is not
   the exact value of a double, so a rounded reference is a `CONTRACT_VIOLATION`.
2. A continuum quantity is the engine's exact value. A value with no terminating decimal is reported as a fraction.
3. `rawResidual` = continuum − reference, exact and unrounded (decimal scale up to 1074, the smallest subnormal).
4. `sameFloat64` on a numeric diff is a **diagnostic**: true when the continuum value rounds (IEEE round-to-nearest-even)
   to the very double Frontier holds. The contract recomputes it. **It never changes a verdict**: the difference is
   float64 representation of the same number, still a MISMATCH.
5. PASS needs the two states to be identical, quantity by quantity, exactly.

Inputs go the other way: a float64 input (rates, starting stocks) is read as its shortest round-trip decimal and must be
exact in micro-units, or the run is UNSUPPORTED before any engine runs.

## Compatibility exception: validation tightened within continuum-lab/2 (owner, 2026-12-25)

A change of rules normally needs a new schema version. The owner approved one exception: the checks below were added without
moving to `continuum-lab/3`. An independent review had shown that altered files could still read as valid.

| Rule | What is now refused (`CONTRACT_VIOLATION`) |
|---|---|
| 6. State agreement | a state difference that no diff reports; a diff value that is not the value in its state; a semantic difference where the states are the same; an exact text that is not a non-terminating fraction, or that `semanticReason` does not name; a non-zero number left in the state behind such a fraction |
| 7. Settlement time | a reference that is not settled to `targetMs`; a continuum state at another instant, unless the run reports the shortfall as an `accruedAtMs` difference (a MISMATCH) |

Why the version stays at /2:
- No shape, field, enum, API path or verdict name changed. The checks enforce only what a run already claims.
- Every recorded /2 run in the two pinned sets and all seven TEST FIXTURE runs keep their verdicts.
- A reader built before the change still reads every new run. It only misses the extra refusals.
- **A valid run cannot become a PASS because of this change.** The checks only add refusals.

The exception covers this change only. The next change of rules needs a new schema version.

## Trusted recordings

The contract sees one file. It refuses `375/98` edited to `1/3` on its own, because the reason still names 375/98. It
cannot refuse a file where the fraction **and** its reason were both changed: that file is self-consistent. The manifest can.

A runs folder is accepted as a whole or not at all (`loadRecordedEvidence`):
1. its `MANIFEST.sha256` must hash to a value in `TRUSTED_LAB_MANIFESTS`, which is reviewed code outside the folder, so
   rewriting the manifest to fit an altered file does not help;
2. the folder holds exactly the runs the manifest lists, each with its recorded hash;
3. every run is a valid /2 experiment.

A refused folder serves no recorded run. The TEST FIXTURE runs stay, and `/status` gives the reason. The folder is checked on
every request. To check a folder without a server: `node node_modules/tsx/dist/cli.mjs script/continuum-lab-verify.ts <folder>`.

The pin proves that the files are the ones that were reviewed. It does not prove that the engine computed them correctly.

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
| Claude 1 | `shared/continuumLab*.ts` (`continuum-lab/2`; a change of rules needs a new schema version); `server/continuumLab/**`; `script/continuum-lab-preview.ts`; the lab proxy entry in `vite.config.ts`; the lab registration line in `server/routes.ts`; `docs/continuum-lab/**`; the external-engine adapter |
| Claude 2, **exclusive** (owner, 2026-12-25) | `client/src/lib/continuumLab/**` (loader and view model; import the shared contract, never redefine it); `client/src/components/lab/continuum/**` and their tests. Nobody else edits these files: the lead reviews and merges, and sends UI findings to Claude 2 instead of patching them. A schema change that breaks these files is handed to Claude 2 with failing tests, not fixed in place |
| Claude 2, reserved, coordinated | `client/src/App.tsx`: exactly one lazy import and one `<Route path="/lab/continuum">` before the catch-all route. Nobody else edits `App.tsx` on this branch. Claude 1 reviews the diff. |
| Kilo | No code. A test catalogue and browser evidence against the fixture ids, in the evidence folder `continuum-lab-ui/kilo/` |

The normal HUD and `TerritoryHud` are not touched.

## Preview ports and procedure (the shared game server on :5000 is never restarted)

**/2 previews:**
- **Pinned /2 results** (app `c36bee2`, 9 experiments): lab API `127.0.0.1:5111`, page `http://127.0.0.1:3014/lab/continuum`.
- **Current set** (app `a570667`, 13 experiments: the original 12 and `ex-power-underpowered-1h`): API `127.0.0.1:5112`, page `http://127.0.0.1:3015/lab/continuum`.
- 3014 keeps the bundle of `fdfa65c`, as part of the pinned evidence. 3015 is a frozen bundle of the integrated head of this branch. Claude 2's Vite on 3012 also reads 5112.
- The /1 previews (5110, 3013) are stopped. The /1 runs are preserved with a manifest, and their screenshots are in the evidence folder.
- A /1 reader shows /2 runs as INVALID, by design.

1. **Claude 1 runs the lab API preview on `127.0.0.1:5110`.** It mounts only the lab router, with the gate on, no database and no chain.
2. **Claude 2 runs Vite on `127.0.0.1:3012`; the lead's integrated build (UI + adapter on `feat/continuum-lab`) runs on `127.0.0.1:3013`** with `CONTINUUM_LAB_API=http://127.0.0.1:5110`. Vite then proxies `/api/dev/continuum` there and everything else as usual. Port 3010 belongs to another agent and 3011 to Claude 1; do not use either.
3. **Kilo browses `http://127.0.0.1:3013/lab/continuum`** (the integrated build) at 1440×900 and 390×844, and starts or stops nothing.
4. **Until the preview exists, Claude 2 tests against the shared fixtures directly.** Import `LAB_TEST_FIXTURE_RUNS` and serve them through a stubbed `fetch`.

## Experiment runs (actual engine, recorded offline)

`script/continuum-lab-record.ts` runs each synthetic base through Frontier's real `settle()` and through
the external engine as a separate process (`CONTINUUM_ENGINE_DIR`, source kept outside this repo). It
writes one JSON per run to `CONTINUUM_LAB_RUNS_DIR`, which must be outside the repo. The lab serves those
files when `CONTINUUM_LAB_RUNS_DIR` is set. There is still no compute endpoint.

### continuum-lab/2 results (pinned at `c36bee2`)

The `c36bee2` re-recording (`continuum-lab-runs-v2/app-c36bee2-engine-9489718`, read-only, SHA-256 manifest) is identical to the
`b8b0c5d` recording below apart from the app commit and the timings.
**Two of its PASS runs are retired:** `power-boundary-24h` and `warehouse-boundary-24h` start from bases the game's build rule forbids.
The comparison of every /1 and /2 experiment, with an exact oracle separating representation from actual errors, is in
[V1_V2_COMPARISON.md](./V1_V2_COMPARISON.md). The current set (`36ecd5b`) has 6 PASS and 6 MISMATCH; it adds two reachable
boundary experiments and three long-horizon ones (7 d, 7 d with a boundary, 30 d).

**Set `a570667` (served now): 13 experiments, 7 PASS and 6 MISMATCH.** The `36ecd5b` folder stays untouched. Its 12 experiments were
recorded again on the new app commit and are identical apart from the app commit and the timings. The addition is
`lab-ex-power-underpowered-1h`, a PASS 14/14: supply 55, demand 64, so efficiency is 55/64. Fuel is the one resource the
shortage must not reduce, and it ends at 240 (scaled by the shortage it would be 206.25). Nothing reaches the cap. As in every run,
the engine receives the rates as data; the rates themselves are checked against hand-computed values in `engineAdapter.spec.ts`.

Recorded 2026-12-25, app `b8b0c5d`, engine `9489718` (unmodified runtime), folder `continuum-lab-runs-v2/app-b8b0c5d-engine-9489718`.
**3 EXPERIMENTAL_PASS, 6 MISMATCH, 0 UNSUPPORTED.** Every residual below is exact.

| runId | what | /2 result |
|---|---|---|
| `lab-ex-constant-rate-1h` | constant rate, 1 h | MISMATCH 12/14. iron and crystal: representation only (`sameFloat64` true). Iron: Frontier 416.31999999999999317878973670303821563720703125, engine 416.32, residual 0.00000000000000682121026329696178436279296875 |
| `lab-ex-cap-saturation-24h` | cap saturation, 24 h | MISMATCH 13/14. crystal: representation only. Frontier 1133.9600000000000363797880709171295166015625, residual −0.0000000000000363797880709171295166015625 |
| `lab-ex-construction-at-target-1h` | Mine upgrade completes at the target | MISMATCH 12/14. iron and crystal: representation only (same values as constant-rate). Level applied, no production after it: exact |
| `lab-ex-reward-partial-1h` | the mine fills after 25 min | MISMATCH 13/14. rewardProgress **beyond** representation (`sameFloat64` false): Frontier 2.49999999999998845368054389837197959423065185546875, engine 2.5, residual 0.00000000000001154631945610162802040576934814453125 |
| `lab-ex-reward-fraction-1h` | the mine fills after 375/9.8 min | MISMATCH (semantic) 13/14. Exact 375/98; its nearest double is 3.826530612244898, Frontier holds a different double, 3.82653061224489743352705772849731147289276123046875 |
| `lab-ex-construction-boundary-24h` | Mine upgrade at +5 h, 24 h | **EXPERIMENTAL_PASS** 14/14. Weak test: every stock ends at the cap of 1900 |
| `lab-ex-power-boundary-24h` | plains, exact in binary. Power Plant at +22 h: efficiency 1/4 → 7/8 | **EXPERIMENTAL_PASS** 14/14. Crystal 1305 and fuel 480, unsaturated. Old rates throughout would give crystal 1080; new rates throughout would saturate at 1500 |
| `lab-ex-warehouse-boundary-24h` | plains, exact in binary. Cap 700 binds, Warehouse at +20 h raises it to 1100 | **EXPERIMENTAL_PASS** 14/14. Crystal 940 = 700 + 240. No cap rise would give 700; the new cap throughout would give 1100 |
| `lab-ex-warehouse-boundary-tundra-24h` | realistic base, Warehouse 2 → 3 at +5 h (cap 1500 → 1900) | MISMATCH 13/14. Iron and fuel fill to 1500, then to 1900: exact. Crystal: representation only (1133.96 as above) |

Reading: on the plains bases, where every rate is exact in binary, the construction boundary (power efficiency change,
cap rise after the cap has bound) matches exactly. Every MISMATCH on the tundra base is float64 representation of the
same number, except the two reward-progress runs, which differ beyond representation (float64 accumulation in
Frontier's `settle()`). The first recording of `09b2438` (two experiments above `MAX_BUILDING_LEVEL`, refused as
INVALID) is kept in `continuum-lab-runs-v2/app-09b2438-engine-9489718`; `b8b0c5d` adds a test that every experiment
starts from a reachable base.

### continuum-lab/1 results (superseded, kept)

Recorded 2026-12-25 (app `d1858d5`, engine `9489718`, unmodified runtime), served on 5110. Under /1 the references were
shortest decimals, so representation differences read as exact. The earlier phases are kept beside them
in the evidence folder: phase 1 (app `e530298`, engine `532c84a`) and phase 2 (app `f4c66e3`, engine `3e56147`).

| runId | what | /1 result |
|---|---|---|
| `lab-ex-constant-rate-1h` | constant-rate production, 1 h | **EXPERIMENTAL_PASS**: 14/14 fields exact |
| `lab-ex-cap-saturation-24h` | cap saturation, 24 h | **EXPERIMENTAL_PASS**: 14/14 exact |
| `lab-ex-construction-boundary-24h` | a Mine upgrade completes 5 h into a 24 h window | **EXPERIMENTAL_PASS**: 14/14 exact. Crystal reaches 1900 only because the rate doubles at hour 5; with no split it would end at 1133.96 |
| `lab-ex-construction-at-target-1h` | the upgrade completes exactly at the target | **EXPERIMENTAL_PASS**: 14/14 exact (level applied, no production after it) |
| `lab-ex-reward-partial-1h` | the mine fills after 25 minutes | MISMATCH, 13/14. The exact value is 2.5; Frontier's float64 gives 2.4999999999999885 (`1900 − 1880.4` = 19.59999999999991). Raw residual 0.0000000000000115 |
| `lab-ex-reward-fraction-1h` | the mine fills after 375/9.8 minutes | MISMATCH (semantic), 13/14. The exact value is 375/98, which has no terminating decimal; float64 gives 3.8265306122448974 |

The engine models:
- constant rates over whole hours;
- the storage cap;
- reward progress;
- a construction completing inside the window, on the hour grid. Rates and the cap change at that boundary.

How it models them:
- Reward progress and the post-construction rates and cap are passed by the adapter as data.
- The engine applies the rules itself, in exact integer and rational arithmetic.
- A value with no terminating decimal is reported as a fraction, never rounded.

The engine refuses with UNSUPPORTED, never approximating:
- a completion before the window or off the hour grid;
- sub-hour targets;
- a cap that binds at a boundary while a sub-micro-unit remainder is carried.

How the panel shows them:
- A field the engine does not report is shown as UNSUPPORTED, never its placeholder state value.
- A semantic difference on a quantity shows the engine's exact text, such as `375/98`.

## Not claimed

- Exact parity (/2, `a570667`) is shown for seven synthetic runs. It covers whole-hour windows of 1 h, 24 h, 7 d and 30 d, with at most one construction per window.
  - Long horizons are recorded since `36ecd5b` (`long-7d`, `long-boundary-7d`, `long-30d`), on bases kept below the cap.
  - Sub-hour instants are refused.
- The engine does not derive rates or caps. Frontier's `ratesPerMinute` and `capacityOf` (including power efficiency) give the before and after values, and the adapter passes them as data. Parity tests time integration, the cap, the boundary split, construction application and reward progress; it does not independently test the rate formulas.
- Reward progress reaches its cap of 6 in every 24 h run, so the boundary runs do not test partial reward across a boundary.
- The MISMATCH runs are not engine faults. They are float64 representation or accumulation in Frontier's `settle()`, measured exactly. Whether that matters for payouts is not assessed here.
- No timing in a fixture is a measurement. Experiment timings are single local runs (one base). They say nothing about scale, and the total includes process start-up.
