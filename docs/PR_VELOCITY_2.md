# Performance, second part

Branch `perf/velocity-2` on `perf/world-refresh` (`34999f0`). Local only: no push, no public pull request, no deployment.

## What changed

- The planet is drawn from orbit before its close-up surface is prepared.
- The planet's pictures are fetched beside the scripts instead of after them.
- One plot lookup serves every layer in a world update.
- A graphics setting: Low, Balanced, High (as before, and the default), Ultra. The player's choice is never changed by the game. Every
  setting shows all territories, buildings and threats.
- A material replaced while the planet is being prepared no longer stalls the preparation.

No game rule, time, price or server answer changed.

## Measured

Same computer, builds in turn, medians of four starts. Before is `34999f0`, after is `46d8ca0` (an earlier commit of this branch; the
start was not measured again on the final one):

| Start | Before | After |
|---|---:|---:|
| New browser: planet | 8,013 ms | 3,354 ms |
| New browser: controls | 2,105 ms | 2,026 ms |
| Empty file cache: planet | 3,007 ms | 2,602 ms |
| Return visit: planet | 1,765 ms | 1,725 ms |
| Return visit: controls | 586 ms | 694 ms |

- **The work was moved, not removed.** The graphics driver still needs 3.7 to 5.4 s once per new browser, now in the background. While it
  works, single pictures take up to 87 ms.
- **Targets missed:** controls under 1 s on a first visit, longest freeze under 150 ms (it is 224 to 314 ms).
- **World refresh:** 274 ms with nothing changed, 311 ms with 100 changed plots, 1,083 ms with 3,000. 756,000 plots compared with a full
  read, none differed. Unchanged from `34999f0`; other programs were running.
- **Long session:** 8 minutes and 12 rounds with every menu: page elements, listeners and textures flat, page memory 44.5 to 48.2 MB.
  Hours were not tested.
- **Graphics setting:** Low raises the whole-planet view from 71 to 115 pictures a second and close views by 0 to 3. Ultra halves both.

## Verification

`verify:full` first failed at `5760ee0`: one client test still looked for the planet's colour conversion in the file it had been moved out
of. The conversion was there. The test now checks the finished shader, from orbit and close up. The stamp of the final commit is the record.

## Rollback

Each commit reverts on its own. The setting is stored in the browser only.

## Open

- Kilo's independent check of `34999f0` and of this branch.
- Owner: which planet picture (the current one stays until then), and when 5090 is updated.
- Outdated dependencies are listed in a private register. Nothing was upgraded here.
