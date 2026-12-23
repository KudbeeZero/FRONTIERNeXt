# Frontier cinematic gameplay review (Claude, 2026-12-22)

Local game only (http://localhost:5000, #314 build, hardware GPU, headless Chromium). Screenshots:
- New: `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-cinematic\` — `cine-d-00-orbit`, `cine-d-01…05-descent` (150 / 500 / 900 / 1500 / 2600 ms after Show on Globe), `cine-d-06-plot-closeup`, `cine-d-11-return`, `cine-m-00-orbit`, `cine-m-01-tap`.
- Earlier: `…\2026-12-22-overnight\ux\` (18 menu screenshots), `…\2026-12-22-overnight\perf\`, `…\2026-12-22-pr314-playtest\` (demo video).
Performance figures are from `OVERNIGHT_ENGINEERING_REPORT.md` P4 (not re-measured here).

## What works
- **Orbit view** (`cine-d-00`): the globe with biome colour, the hex overlay around owned land and the faction outposts reads as a living planet.
- **Tactical targeting** (`cine-d-05`): the lock-on rings and the Return button make it obvious which plot the Commander means and how to get back.
- **Commander presence**: the terminal names the plot, its defence and yield, and the answer and the camera agree (plot 1211 in text and on screen).

## Findings, by priority
| # | Area | Observation (evidence) | Recommendation |
|---|---|---|---|
| C1 | Territory close-up | At plot distance the terrain texture is visibly pixelated and blurred (`cine-d-05`, `cine-d-06`); the planet texture is sized for orbit. | Stream a higher-resolution tile (or detail texture / normal map) for the focused region during descent; fade it in at the end of the flight. |
| C2 | Building visibility | The owned plot is a flat yellow square with one small tower (`cine-d-05`); improvements, defence and production are not visible from the camera. | Render built improvements (turrets, depots, facilities) as distinct low-poly props on the plot; scale with level; show defence as a shield ring whose thickness is the defence level. |
| C3 | Commander terminal covers the scene | Docked terminal occupies the left ~30% during the descent (`cine-d-02…06`) and Escape did not close it (`cine-d-06` = `cine-d-05`), which also blocked the Command Center's MINE / COLLECT buttons in this run. | During a flight, collapse the terminal to its header; restore it on arrival. Bind Escape to close/collapse. |
| C4 | Numbers on the plot card | "IRON 0.72 / FUEL 0.58 / CRYSTAL 0.36" next to "Yield: moderate (72)" (`cine-d-05`, mobile `cine-m-01`): unitless client constants (truth matrix M01). | Show the server's yield per mine with a breakdown (`FRONTIER_MODIFIER_ARCHITECTURE.md`). |
| C5 | Mobile plot selection | Tapping a plot opens two stacked panels for the same plot (top card "PLOT #11191 SWAMP ZONE" and bottom sheet "SWAMP PLOT #11191") with repeated data (`cine-m-01`). | One bottom sheet on mobile; the floating card only on desktop. |
| C6 | Top-of-screen overlap | Mission card sits over the ASCEND opt-in banner; banner text shows through (`cine-d-00`, `cine-m-01`). Also in the overnight UX review. | Stack banners in one queue. |
| C7 | Descent smoothness | Flight frames hold 34.5 FPS average with 10 FPS lows and 305 ms main-thread stalls on selection (overnight P4). | Remove the selection stall; reduce geometry during flight (overnight top-5 optimizations). |
| C8 | Defence wording | Terminal "Defense: undefended (1)" vs card "Defense Level 1" (`cine-d-05`). | One wording. |
| C9 | Mobile header | "0.00 ALG…" clipped at 390 px (`cine-m-01`). | Compact wallet pill on mobile. |

## Not yet observed (pending capture)
- **Mining animation and resource-collection feedback**: the capture could not reach the MINE / COLLECT buttons because the terminal covered the Command Center (C3). Retry with the terminal closed first.
- **Construction animation, battle notifications, subplot readability up close**: need a scripted build/attack on the local stack; no screenshots yet, so no claims.

## Next capture (when useful)
Re-run `scratchpad/pw/cine.cjs` with the terminal closed before the mining and collection steps, add a build and a simulated incoming battle, and record a short clip of the descent for C1/C2 before/after.
