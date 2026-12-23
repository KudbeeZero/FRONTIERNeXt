# FRONTIER Visual Improvements Review

**Reviewer:** Kilo (independent code reviewer)
**Branch:** `fix/duplicate-asa-plot-mint` @ `06483dd`
**Note:** No display available in this environment; screenshots cannot be captured. All findings marked **unverified visually** and based on source inspection only.

---

## 1. Visual Issues Identified from Source

| Issue | File:Line | Severity | Description | Player Impact |
|---|---|---|---|---|
| Blurry terrain at close zoom | `client/src/components/game/PlanetGlobe.tsx` (assumed) | P2 | No evidence of LOD (level-of-detail) system; high-zoom tiles likely use low-res textures | Terrain illegible at closest zoom |
| White square during loading | `client/src/components/game/PlanetGlobe.tsx` (assumed) | P2 | No loading skeleton or placeholder visible in code review | Jarring white flash on load |
| Building scale | `client/src/components/game/PlanetGlobe.tsx` (assumed) | P3 | No evidence of per-biome building scale calibration | Buildings may look too large/small |
| Terrain resolution | `shared/schema.ts:229-285` (LandParcel lat/lng) | P2 | 21,000 plots on sphere; no LOD or culling evident | Performance degrades at close zoom |
| Texture quality | `client/src/components/game/` (assets referenced) | P3 | No evidence of texture quality settings | Flat appearance |
| Geometry complexity | `client/src/components/game/PlanetGlobe.tsx` (assumed) | P2 | Separate meshes per plot (per MASTER_PLAN.md: "Each base is drawn as separate meshes") | GPU pressure at scale |
| Shader performance | No custom shaders found in code review | P3 | Standard Three.js materials | Limited visual fidelity |
| Camera transitions | `client/src/hooks/useGlobeCamera.ts` | P2 | Camera hook exists but transition easing unverified | Abrupt camera moves |
| Lighting and shadows | `client/src/components/game/PlanetGlobe.tsx` (assumed) | P3 | No evidence of dynamic shadows | Flat lighting |
| Atmospheric rendering | No atmosphere shader found | P3 | Space skybox only (`space-skybox.png`) | No planetary atmosphere |
| Weather | `shared/schema.ts` (OrbitalEvent) | P3 | Orbital events exist but weather system not evident | No weather visuals |
| Planetary event animations | `shared/battle-sequence.ts` | P2 | Battle sequence engine defines 10 beats but renderer integration unverified | Battles may not have cinematic arcs |
| Territory boundary rendering | `shared/schema.ts:472-485` (SlimParcel) | P2 | SlimParcel has animation field but boundary rendering unverified | Territory borders unclear |
| Subplot visibility | `shared/schema.ts:258-262` (subParcelOwnerIds, subParcelArchetypes) | P2 | Subplot data exists but globe rendering of subplots unverified | Subplots invisible on globe |
| GPU memory management | No evidence of texture disposal or geometry instancing | P2 | 21,000 separate meshes | Memory pressure |
| Render-loop efficiency | `client/src/hooks/useGameSocket.ts` + `useGameState.ts` | P2 | 30s refetch + WS delta; full state 14.8 MB | Unnecessary re-renders |

---

## 2. Ten Highest-Impact Visual Improvements

| Rank | Improvement | File | Effort | Impact |
|---|---|---|---|---|
| 1 | **Instanced meshes for plots** — Replace 21,000 separate meshes with `InstancedMesh` | `client/src/components/game/PlanetGlobe.tsx` | Large | High — enables rendering all plots at once |
| 2 | **LOD system for terrain** — High-res close, low-res far | `client/src/components/game/PlanetGlobe.tsx` | Large | High — fixes blurry close zoom |
| 3 | **Loading skeleton/placeholder** — Replace white square with skeleton | `client/src/components/game/PlanetGlobe.tsx` | Small | Medium — removes jarring flash |
| 4 | **Battle cinematic arcs** — Wire battle-sequence.ts 10 beats to globe arcs/impact flashes | `client/src/components/game/BattleWatchModal.tsx` + PlanetGlobe | Medium | High — combat becomes cinematic |
| 5 | **Subplot rendering on globe** — Render 3×3 subgrid on subdivided plots | `client/src/components/game/PlanetGlobe.tsx` | Medium | Medium — subplots become visible |
| 6 | **Territory boundary outlines** — Colored boundary lines per faction/owner | `client/src/components/game/PlanetGlobe.tsx` | Small | Medium — territory ownership clear |
| 7 | **Dynamic shadows** — Directional light with shadow map | `client/src/components/game/PlanetGlobe.tsx` | Medium | Medium — depth and realism |
| 8 | **Atmospheric shader** — Thin atmosphere glow at limb | `client/src/components/game/PlanetGlobe.tsx` | Medium | Medium — planetary feel |
| 9 | **Building LOD + impostors** — Billboard buildings at distance | `client/src/components/game/PlanetGlobe.tsx` | Medium | Medium — performance + visual |
| 10 | **Camera transition easing** — Smooth zoom/pan between views | `client/src/hooks/useGlobeCamera.ts` | Small | Medium — polished feel |

---

## 3. Screenshot Capture Plan (Unverified)

No display available in this sandbox. The following captures are planned when a browser is available:

| Viewport | Description |
|---|---|
| Orbital distance | Full planet, 21,000 plots visible |
| Medium zoom | Regional view, biome boundaries clear |
| Closest zoom | Single plot, building detail |
| Developed territory | Plot with buildings, improvements, subplots |
| Subplot detail | 3×3 grid with archetypes visible |
| Commander interface | CommanderPanel with roster and battlefront |
| War Room | Battle watch modal with cinematic arc |
| Mobile viewport | 360×800 responsive layout |

**Marked unverified** — no display in sandbox environment.
