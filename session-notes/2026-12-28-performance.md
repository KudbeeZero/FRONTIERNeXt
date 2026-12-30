# 2026-12-28: performance

Branch `perf/world-refresh` (local only) on `feat/living-command` at `ee288e8`. Last code commit `37e5711`.

- The planet no longer freezes the page while it is prepared, files are compressed once, and the server reads only changed plots.
- Measured before and after on one machine: controls respond in 1.2 s instead of 2.3 s on a first visit, the planet is drawn in 2.4 s instead of 4.7 s, and a world refresh takes 144 ms instead of 1,102 ms. Frame time and memory did not change.
- Full record with conditions, risks and rollback: [PR_WORLD_REFRESH.md](../docs/PR_WORLD_REFRESH.md).
- Open: Kilo's independent check; the owner's choice about a smaller planet picture; the owner's game on 5090 is not updated.
