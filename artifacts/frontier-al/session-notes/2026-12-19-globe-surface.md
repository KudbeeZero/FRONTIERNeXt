# 2026-12-19 — globe surface and hidden controls

- Tiles were black: `vertexColors` on `planeGeometry`. Removed.
- Map art was dark, then over-boosted to compensate: added `colorspace_fragment`, dropped exposure/floor.
- Unclaimed plots drawn as small dots (`UNOWNED_FILL_SCALE`).
- Plot hover label no longer scales with zoom.
- Globe controls and orbital notices moved out from under the desktop side panels.
- Not checked: real GPU, owned tiles, battles, other screen sizes.
