# Living Architecture (prototype)

A settlement on a real plot of the game's planet: nine buildings, three headquarters levels, roads, haulers, energy lines, steam, day and night, and one
flight from the planet down to a door. Made in code: no model was bought, downloaded or generated.

- `client/architecture.html`, `client/src/architecture-lab/`: a development page. The game does not link it and the build does not contain it.
- Open without a server: `node script/labPage.cjs <folder>`, then `index.html`. Development: `/architecture.html`.

| Uses the game's own | Invented |
|---|---|
| Positions of all 21,000 plots (test against the server's function); size of a plot; order of the nine subplots; three building levels; planet picture; officer rules, ranks and insignia; portraits | The settlement and its owner; five officers; armory, academy and battery as buildings (labelled "concept") |

| File | |
|---|---|
| `kit.ts` | plates, tapered blocks, trusses, pipes, windows, materials; merged into few draws |
| `buildings.ts` | the nine buildings and their moving parts |
| `world.ts` | planet, ground, pit, sky, stars, steam |
| `showcase.ts` | settlement, traffic, camera, light, three quality levels, measuring |

**Measured** on the built-in Intel HD 530, 1366x768, 31% other load: low 15 ms a frame, balanced 34 ms, high 45 ms. From 1 to 300 settlements
the region view grew from about 34 to 38 ms: the nearest is drawn whole, all others share one small model. Phone size, low, on the same computer: 7 to 9 ms.
Not tried on a real phone. Half-size glow was tried and removed: 1 ms is within the noise.

**Known limits:** the ground close to the settlement is invented, not the planet's own height; neighbours are placed apart for clarity; the first start
freezes for up to 3 s while textures are drawn.

**Into the game:** the globe's base models (`GlobeBases.tsx`) could be replaced building by building, behind a switch, starting with the headquarters.
That changes the globe, so it needs its own approved unit.
