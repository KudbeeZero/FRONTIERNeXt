# 2026-12-22 — Commander targeting, return to view, View Defenses, Review Resources

## Play
Open the game (wallet-free PLAY NOW), open the Commander terminal (floating COMMANDER button) and ask
"Show me my most vulnerable territory."
- **Show on Globe:** the camera descends to the plot; cyan corner brackets lock on in 0.7 s and a
  scanning arc circles the plot.
- **Return (↩, zoom stack):** flies back to the view before the first territory flight; it then hides.
- **View Defenses:** opens the territory's base at a new Defences card (level, influence, status),
  highlighted for 4 s.
- **Review Resources** (ask "How is my civilization doing?"): opens the base at the stores table,
  highlighted.
- **Inspect Territory:** opens the territory's base.

## Changes
- `lib/globe/targeting.ts` + `globe/SelectionMarker.tsx`: lock-on brackets and scanning arc; reduced
  motion shows them locked and still.
- `lib/globe/flight.ts` `viewForReturn` + `useGlobeCamera.ts` + `PlanetGlobe.tsx`: remembered view and
  Return flight (reduced motion: instant).
- `lib/territoryUi.ts`: `openBase(parcelId, section)`. `TerritoryPanel.tsx`: Defences card; scroll and
  highlight the requested section. `TerritoryHud.tsx`: View Defenses and Review Resources open their
  section.

## Evidence
- Tests: targeting 5, Return view 5 (`viewForReturn`: orbital only, first view kept, Return destination, same-click interruption), territory windows 4 (all failed before the code). Client
  suite 110 files / 659 tests; tsc clean.
- Recorded browser demo (headless Chromium, software WebGL, wallet-free, dev-mode build): all steps
  passed. Return visible after the flight and hidden after use; Defences card level 1, Secure;
  resources highlighted; Inspect opened "BASE · PLOT #1211 · MOUNTAIN"; mobile (390×844): lock-on and
  Return visible; no wallet requests; no page errors.
- Files (scratchpad, not committed): `scratchpad/demo/frontier-commander-demo-desktop.webm` (about
  84 MB), `desktop-01..08-*.png`, `mobile-01..03-*.png`.

## Limits
- Follow-ups from review (not fixed here): after a manual zoom back to orbit and a new selection, Return goes to the first remembered view, not the newer orbit;
  touching the globe during a Return flight stops it close to the ground with no Return button; a section request that arrives before any territory exists can highlight later; the camera-hook and panel wiring have no hook or component tests.
- Follow-up (pre-existing): after Return the plot stays selected; clicking that same plot again does not fly back (only Show on Globe does), and the close view no longer tilts toward it.
- The Return decision is one pure, tested function (`viewForReturn`); its wiring in the camera hook and the zoom-press stop are verified by reading and the browser demo (no hook test harness).
- The Defences highlight was missed once by the demo's timing check at about 1 fps; it lasted 2.5 s,
  now 4 s. Not re-measured after the change.
- Not tried on a GPU browser or a real phone.
- Defences shows the territory's stored level, influence and attack status only; there are no defensive
  buildings to list.
