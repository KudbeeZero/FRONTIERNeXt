# perf: faster start, planet and world refresh

Status: **part of the local main candidate** (see [MAIN_INTEGRATION.md](./MAIN_INTEGRATION.md)). Not pushed. Branch `perf/world-refresh`, base `feat/living-command` at `ee288e8`
(code verified at `802983b`). Last code commit: `37e5711`. The `verify:full` stamp of the branch head is the record of verification.

## Summary

The page froze while the planet's shaders and clouds were prepared, and the server read and compared all 21,000 plots
for every refresh. Both are fixed. No rule, price, reward, battle or permission is changed, and there is no migration.

## Independent result (Kilo, 2026-12-29, `34999f0`)

Accepted for local play, not for the public site. Same direction, smaller size: the server refresh was 4.83 times faster where the table below
shows 7.7 times. No difference in correctness or privacy was found. Use the independent figure when only one is quoted.

## Measured result

Median, with the slowest run (browser) or p95 (server) in brackets. Two rounds in the order before, after, before, after.
8 browser runs per build, each with a first visit, a return visit and an account switch; 28 server refreshes per build.

| | Before `ee288e8` | After `37e5711` | Change |
|---|---:|---:|---:|
| First visit: controls respond | 2,320 ms (3,479) | 1,152 ms (1,402) | -50% |
| First visit: planet drawn | 4,672 ms (9,947) | 2,405 ms (6,884) | -49% |
| First visit: page frozen, total | 2,463 ms (6,702) | 1,358 ms (1,832) | -45% |
| First visit: longest freeze | 539 ms (3,640) | 300 ms (378) | -44% |
| Return visit: controls respond | 1,979 ms (2,500) | 999 ms (1,182) | -50% |
| Return visit: planet drawn | 4,244 ms (5,611) | 2,238 ms (2,429) | -47% |
| Account switch: controls respond | 1,311 ms (1,766) | 444 ms (523) | -66% |
| Account switch: longest freeze | 489 ms (585) | 256 ms (291) | -48% |
| Server: world refresh | 1,102 ms (1,240) | 144 ms (289) | -87% |
| Server: longest wait of an unrelated request | 1,075 ms (1,199) | 52 ms (154) | -95% |
| First visit download | 6.14 MB | 4.45 MB | -27% |
| Main script, compressed | 1.14 MB | 0.83 MB | -27% |

Smaller gains: Battlefront 77 to 63 ms, Armory 146 to 124 ms on first opening. **No clear change:** My Land (137 to 102 ms, runs
overlap), return visit download, world file size, frame time (16.7 ms, p95 16.8) and memory (46.7 MB). Nothing measured got worse.

**Conditions.** i7-6700HQ, 8 logical processors, Windows 10, headless Chrome with the graphics card, 1366x768, 21,000 plots, one
database for both builds. Other programs used 33 and 43% CPU before the "before" runs, 33 and 37% before the "after" runs.
An earlier round is left out because the load was unequal (79% against 34%), which favoured the new build. It is kept in
`round1-unequal-load/`. "Account switch" is a new session and a reload, not the button in the developer panel.
Raw files are in the private `FRONTIER_EVIDENCE/performance/` folder.

## Changes in the browser

### 1. Planet: shaders and clouds, `c510d8b`
- **Files:** `PlanetGlobe.tsx`, `GlobeClouds.tsx`, `lib/globe/warmShaders.ts`, `lib/globe/cloudPattern.ts`
- **Problem:** the first frame waited for every shader (2.9 s of one profiled load); the cloud picture took 1.5 s in one piece.
- **Change:** shaders are prepared in the background before the first frame, for at most 6 s. The same cloud picture is computed in slices and fades in.
- **Tests:** `warmShaders.test.ts`; `cloudPattern.test.ts` compares sampled pixels with the old formula.
- **Effect:** in single profiled loads, waiting for shaders fell from 2,906 to 177 ms and cloud work from 1,492 to 144 ms.
- **Risk:** in all three rounds the very first visit after a build started needed 6.1 to 6.9 s to draw the planet (before: 8.0 to 10.4 s); the other nine took 2.1 to 2.7 s. The likely cause is that the graphics driver had not kept the shaders yet. After 6 s the planet is drawn even if they are not ready.

### 2. Downloads and start, `19152da`
- **Files:** `server/packedAssets.ts`, `server/static.ts`, `server/stateRoutes.ts`, `server/stateFeed.ts`, `client/src/lib/stateSync.ts`, `vite.config.ts`, `planet_albedo.webp` and its three users
- **Problem:** the server compressed files again for each request; the world file waited for the state; the planet picture was a 4.1 MB PNG.
- **Change:** files are compressed once at build time; files with a fingerprint in the name are cached for good; the world file is requested at the same time as the state; the picture is lossless WebP with identical pixels.
- **Tests:** `packedAssets.spec.ts` (encodings, fallback, unknown file), `stateFeed.spec.ts`, `stateSync.test.ts`.
- **Effect:** main script answered in 9 instead of 220 ms, world file in 6 instead of 137 ms, planet picture 33% smaller.
- **Risk:** the build takes longer. The page itself is never cached, and an old script name answers 404, which the existing recovery screen handles.

### 3. Plot lookups, `dd0c701`
- **Files:** `lib/plotIndex.ts`, `GameLayout.tsx`
- **Problem:** the main screen searched all 21,000 plots several times per draw.
- **Change:** one index per world update, rebuilt whenever the world changes, so it cannot outlive its data.
- **Tests:** `plotIndex.test.ts`. **Effect:** not isolated; included in the totals above. **Risk:** low.

### 4. Chart library, `67a01f7`
- **Files:** `App.tsx`, `GameLayout.tsx`
- **Change:** the chart library loads with the two screens that use it. Main script 966 to 870 KB.
- **Risk:** the first opening of the Token screen needs one more download.

## Changes on the server (separate investigation)

### 5. World refresh, `9396b56`, `3d7cc66`, `c31e017`, `37e5711`
- **Files:** `server/storage/parcelRows.ts`, `server/storage/db.ts`, `server/stateFeed.ts`, `shared/stateSync.ts`
- **Problem:** each refresh read all 21,000 plots, turned them into text to find changes, and packed everything again for each new reader.
- **Change:** the database returns one fingerprint for each group of 256 plots, made from the row versions. Only groups that differ are read further. Plots are compared field by field, and the public part of a snapshot is repacked only for changed plots.
- **Tests:** `parcelRows.db.spec.ts` (against a full read, including a transaction that commits late), `stateFeed.spec.ts` (random changes against a full rebuild), `stateSync.spec.ts`.
- **Effect per step** (6 rounds, both versions in turn in one program, busy machine):

| Step | Before | After |
|---|---:|---:|
| Read the world | 892 ms | 199 ms |
| Find what changed | 176 ms | 65 ms |
| Prepare for the first reader | 607 ms | 2 ms |
| Prepare for the next reader | 421 ms | 5 ms |

- **Unchanged:** a write still marks the copy as old, so a reader never gets a state older than the last write. The existing sync format is used; there is no second one.
- **Risk:** the fingerprint depends on Postgres row versions (`ctid`, `xmin`). Every plot is still visited inside the database, but unchanged plots are not sent.

## How a world refresh works now

Everything in this section is in the code of `37e5711`. Ideas that are not built are listed at the end.

**Where the time went (1,102 to 144 ms, median).** Three pieces of work became smaller; none was moved elsewhere:

| Work in one refresh | Before | Now |
|---|---|---|
| Rows sent from the database to the server | all 21,000 | one fingerprint for each of the 83 groups of 256 plots, then only the rows that changed |
| Finding what changed | every plot turned into text twice and compared | the fields of each plot compared directly |
| Packing the public view | all plots, for each new reader | once for everybody; afterwards only changed plots |

**Are unchanged plots still examined?** Yes, twice. The database visits every row to make the fingerprints, and the server
still copies, rebuilds and compares all 21,000 plots in memory. So a refresh of a quiet world is cheaper, not free, and its
cost still grows with the size of the world.

**Is it shared between players?** The read, the comparison and the public view are made once per server process. Requests that arrive
together wait for the same read. For each player the server then adds that player's own plots and builds their list of changes.

**How revisions are matched.** A copy is named by an *epoch* (new when the server starts or rows disappear) and a *version*
(plus one when anything changed). A browser says which one it has and gets the changes since then. When the epoch, the player or
the version does not fit, it gets a full snapshot instead of changes.

**State that depends on time.** The fingerprint only covers what is stored. Before each read, due battles are resolved in the database.
ASCEND that builds up with time is worked out again for every plot at each refresh and sent once it has moved by 0.01.

**Change of owner.** Every write through the game marks the shared copy as old, before and after the write. The next reader waits for
a new read. Connected browsers get the change with the next push, at most 1.5 s later. The old owner's plot is sent as a stranger sees it.
A direct edit of the database marks nothing: it is seen by the next read of a copy older than 2 s.

**Missed updates.** A pushed change that does not continue the browser's copy is not applied; the browser fetches instead. The same happens
after a reconnect or a server restart. Independently of all this, it asks again every 30 s. The fingerprint is taken before the rows are
read, so a transaction that commits in between shows up in the next refresh.

**Going back.** `git revert 37e5711 c31e017 3d7cc66 9396b56`, in this order. No database change is involved.

**Not built, only possible:** updating the server's copy from the changed rows alone, so that a quiet refresh does not touch all plots.

## Test repair, `c2533cd`

The 21,000-plot position test made about 84,000 separate assertions: 4.3 s alone, over its 5 s limit on a busy machine.
It now checks every position in one assertion in 18 ms. A drift of 1e-12 still fails it. The game's position code did not change.
Nothing is skipped and no time limit was raised.

## Correctness

- Built game, three readers (owner, other player, signed-out visitor): collect, build, trade accepted twice at once, ownership change. 588,003 fields equal to the database. A player cannot continue another player's copy.
- Screenshots at planet, region and settlement distance and in four places show no difference other than live game values.
- In an open page, a plot gained and then lost appears and disappears without a reload.
- Browser checks on the built game: phone flows, every place on phone and desktop, trade once only, missing-file recovery, and 16 of 16 requests for another player's private data refused.
- 25 rounds of visiting places: memory 46.5 to 50.2 MB, no missed click, no page error.

## Not reached

- First visit download is 4.45 MB; the goal was 1 to 2 MB. The planet picture is 2.75 MB of it. A lossy version is 0.94 MB, which is a visual choice for the owner.
- Memory over hours of play has not been measured.
- Not tested: phones with real hardware, Safari and Firefox.

## Continuum

Not used, connected or copied. Everything here is ordinary caching and change detection. No performance claim is made about Continuum.

## Audit checklist

- [x] Same machine and data, medians and tails, neutral results listed
- [x] New path equals a full rebuild after representative actions
- [x] Privacy checked for owner, other player and visitor
- [x] No change to economy, battle or ownership rules
- [x] `verify:full` on `34999f0`: PASS-PENDING-MANUAL (1,579 server, 1,454 client, 275 database tests; 4 database tests skipped)
- [ ] Independent check by Kilo
- [ ] Owner approval

## Rollback

There is no database change. Tried in a scratch copy: groups 1, 2, 4 and 5 and the test repair each revert
without conflict (group 5 newest first: `37e5711`, `c31e017`, `3d7cc66`, `9396b56`). Group 3 conflicts with group 4 in
`GameLayout.tsx`; revert `67a01f7` first. `git revert ee288e8..HEAD` restores the previous build.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
