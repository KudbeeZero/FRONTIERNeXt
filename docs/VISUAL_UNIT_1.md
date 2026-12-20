# Visual Unit 1: Close-range terrain

**Review status: partial visual improvement captured; not signed off.** Close terrain now has readable authored material structure, but the painted source remains visibly soft when enlarged. The side-by-side images are the evidence for review; tests alone do not establish visual success.

## Local setup and safety

- Local game at `http://localhost:5000`; blockchain status was `network=localnet`, `ready=true`.
- A fresh disposable QA login was used. The active run's player ID was `2981656d-a3f3-4218-946d-b7b17185a1ad`; it had zero balance and received no welcome bonus. No buy, build, mining, or transfer action was performed. Existing player accounts and territories were not changed, and the world was not reset.
- Harness retries created additional empty disposable QA identities before the final runner held its session. No retry account was used for gameplay actions.
- The world query found 73 claimed plots and **0 developed bases with buildings**. A developed-territory comparison could not be captured without changing territory state, so none was created.

## Baseline and rendering investigation

The existing global albedo, `client/public/textures/planets/ascendancy/planet_albedo.png`, is 1536×1024. At closest zoom it is expanded across a large screen area. The pre-existing grain was enabled at the closest stop and faded to zero by orbit; it modulated brightness but added no source image resolution. The sharpness limit is therefore the low-resolution global color map, rather than a broken distance gate.

The experiment adds a 512×1536 authored atlas with dune contours, clustered ground cover, and fractured stone. It is triplanar sampled in globe space and blended by the painted surface colors only when the camera is at the closest stop. Its frequency was reduced after the first live render showed stipple. Orbit and medium views keep the old albedo-only shading. No globe geometry, parcel data, server state, or gameplay rules changed.

Baseline screenshots were captured before this unit's terrain change. Valid desktop views are 1440×900. Valid baseline material targets include desert plot #11199 and mountain plot #337. The old `baseline-v2-undeveloped.png`, `baseline-medium-desktop.png`, and `baseline-medium-desktop-valid.png` are watchdog overlays and are not evidence.

## Performance

FPS and frame times are from 2.5-second browser samples; draw calls and triangles are instrumented WebGL draw calls per frame. Texture size is the decoded image size. Memory is `performance.memory.usedJSHeapSize` (JavaScript heap only), not GPU memory.

| View | Baseline FPS / median / p95 / max (ms) | Final FPS / median / p95 / max (ms) | Baseline → final draw calls p95 | Baseline → final triangles p95 | Albedo / detail textures | JS heap observed after final |
| --- | --- | --- | ---: | ---: | --- | ---: |
| Orbit, 12u | 60 / 16.6 / 17.7 / 27.2 | 60 / 16.6 / 17.4 / 32.0 | 11 → 9 | 236,608 → 236,384 | 1536×1024 / 512×1536 | 94–129 MB |
| Medium, 6.232u | 60 / 16.7 / 17.2 / 18.0 | 60 / 16.7 / 17.2 / 28.7 | 11 → 11 | 236,608 → 236,608 | 1536×1024 / 512×1536 | 90–186 MB |
| Closest, 2.4u | 60 / 16.7 / 17.9 / 30.7 | 60 / 16.6 / 18.0 / 30.6 | 8 → 8 | 232,416 → 232,416 | 1536×1024 / 512×1536 | 107–136 MB |

The final static samples kept 60 FPS and did not raise draw-call or triangle counts. Heap readings varied widely between repeated samples, and do not support a clean baseline comparison. This means heap impact is **not verified**. GPU memory was not exposed by the browser harness. The WebGL device reported version 2 and a 16384 maximum texture size.

Navigation `loadEventEnd` on final reload samples was 60–164 ms; one rebuild-time sample was 12.4 seconds. There is no matched baseline load-to-ready measure, so these values are not a load-time comparison.

Camera flight samples were variable. The earlier baseline sample recorded median 16.6 ms, p95 19.1 ms, max 37.3 ms, with 2 frames over 33 ms and none over 50 ms. Final desert selection (#11199) recorded 112 frames, median 17.2 ms, p95 30.8 ms, max 187.6 ms, with 4 frames over 33 ms and 3 over 50 ms. Mountain and forest samples also had p95 values near 33 ms. Those final transition samples include page/scene settling and are not a clean regression isolation, but the 187.6 ms hitch means smoothness is **not signed off**.

## Rendered evidence

All stills are full-size captures, not enlarged crops. Each side-by-side is baseline on the left and final on the right.

- [Orbit, desktop](../artifacts/frontier-al/.local/visual-unit-1/baseline-v2-orbit-vs-after-v1-orbit-final.png)
- [Medium, desktop](../artifacts/frontier-al/.local/visual-unit-1/baseline-v2-medium-vs-after-v1-medium-final.png)
- [Closest, desktop](../artifacts/frontier-al/.local/visual-unit-1/baseline-v2-close-vs-after-v1-close-final.png)
- [Unclaimed desert plot #11199, desktop](../artifacts/frontier-al/.local/visual-unit-1/baseline-undeveloped-desktop-vs-after-v1-desert-desktop-final.png)
- [Mountain plot #337, desktop](../artifacts/frontier-al/.local/visual-unit-1/baseline-v2-mountain-desktop-vs-after-v1-mountain-desktop-final.png)
- [Final desert plot #11199, mobile 390×844](../artifacts/frontier-al/.local/visual-unit-1/after-v1-desert-mobile-final.png)
- [Final mountain/forest biome captures, desktop](../artifacts/frontier-al/.local/visual-unit-1/after-v1-mountain-desktop-final.png), [forest](../artifacts/frontier-al/.local/visual-unit-1/after-v1-forest-desktop-final.png)
- [Zoom transition video, 1440×900](../artifacts/frontier-al/.local/visual-unit-1/terrain-zoom-transition.mp4)

The video came from six full-page browser frames and was motion-interpolated to 12 fps. It shows the full orbit-to-desert selection/zoom but is a sampled demonstration, not a native continuous recording.

There is a mobile mountain comparison file in the local screenshot folder, but it is **not valid**: its after image selects forest plot #266 while the baseline is mountain plot #337. It is not linked as evidence. The request to rename that image and remove the mismatched composite was rejected by automatic review because it would modify screenshot evidence. I left both files untouched. The desert mobile capture has no matched desert mobile baseline.

The close comparison shows visible authored contours/facets, while the original large painted regions still look soft. The current result does not replace the 1536×1024 global albedo and should be reviewed before calling the visual goal complete.

## Tests and checks

- Production client build (`vite build --config vite.config.ts --configLoader runner`): passed. It emitted the existing large-chunk, Browserslist, PostCSS, and `eval` warnings.
- Focused LOD test: **1 file, 5 tests passed**.
- `corepack pnpm run test`: failed before test execution because esbuild could not read `../../../../..` (`Access is denied`) and could not resolve `vitest.config.ts`.
- Client suite via `corepack pnpm exec vitest run --config vitest.config.ts --configLoader runner`: **105 files passed, 619 tests passed**.
- The test pre-hook rewrote mission-control generated output. `git checkout -- client/src/components/mission-control/` first failed with `.git/index.lock: Permission denied`; `Get-Process -Name git` found no Git process. The same restore then passed under the approved workspace elevation. No lock file was touched.
- `corepack pnpm run check`: **passed**, exit 0 (`tsc` clean). The precheck regenerated mission-control data; the directory was restored with `git checkout` after confirming no Git process was running.

## Still untested or unavailable

- Developed territory with buildings: none existed at baseline. After the approved QA claim, plot #18989 is owned by the disposable player but remains unbuilt, so a developed-territory capture is still unavailable.
- The underlying source texture remains 1536×1024; the atlas improves surface structure but does not restore geographic detail absent from the source.
- Matched mobile before/after at one identical selected plot.
- Reliable JS-heap comparison and GPU memory.
- Clean camera-flight smoothness baseline; final samples include scene settling and contain a large hitch.
- Behaviour and all non-rendering game systems were outside this unit.

## Approved LocalNet follow-up

- On 2026-12-20, the disposable QA login `70c5f337-4bb8-42d8-921c-ffe322ea0a92` reached the globe through the normal faction flow and the visible “Skip — use wallet address” tag option.
- “Start Here” opened the territory tutorial. The UI said the first territory is free, with no ALGO charge or NFT mint. Claiming it succeeded with the message: `Territory claimed | Plot #18989 is yours. Build a Headquarters first.`
- [Claimed plot screenshot](../artifacts/frontier-al/.local/visual-unit-1/claimed-plot.png) shows the selected forest plot and its build panel. The QA player had 0.5 LocalNet ALGO and the plot displayed 200 iron and 150 fuel.
- The Headquarters build was not submitted. The harness only supports choosing a button by accessible name; its attempt returned the exact output `COMMAND=failed` and suppresses the underlying Playwright error. Multiple visible controls are labeled `BUILD`, so the target could not be selected reliably. Plot #18989 remains owned by this disposable player, with no buildings and no changes to another player's territory.
- Capturing a developed scene remains untested. Completing that capture with this harness would require a selector that can target the first enabled `BUILD` control, or another disposable QA login and another free starter plot.
