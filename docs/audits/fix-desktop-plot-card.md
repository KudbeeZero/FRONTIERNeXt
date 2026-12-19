# Audit — fix/desktop-plot-card

## Problem
- Desktop rendered two plot cards. `ParcelHUD` (top right, 300px) sat underneath the
  right menu (288px), so it was almost entirely hidden.
- `ParcelHUD` held the only "Weapon Strike" button, so desktop players could not reach it.
- `SelectedPlotPanel` (the card that clears the menu) only rendered while `activeTab`
  was `map`; opening any right-menu tab removed it and left only the hidden card.
- On phones the mission banner covered the `ParcelHUD` header.

## Change
- `ParcelHUD` is mobile only, and starts below the mission banner.
- `SelectedPlotPanel` has the "Weapon Strike" button, and it and `LandSheet` stay up on
  desktop whichever right-menu tab is open (`client/src/lib/plotSurfaces.ts`).
- `StrikePanel` raised from z-50 to z-58 (above the plot card at 55, below toasts at 60).

## Checklist
- [x] Test written first (`plotSurfaces.spec.ts`), failed, then passed.
- [x] `check` exit 0; client 563 passed; server 732 passed / 26 skipped; `build` exit 0.
- [x] Browser, local server, 1366x650: card visible on the War and Armory tabs, "Weapon
      Strike" opens its window on top, "Attack" opens the plot sheet.
- [x] Browser, 390x780: `ParcelHUD` header and buttons visible below the banner.
- [x] No server, funds, auth or schema changes.
- [ ] Not fired a weapon from the new button (the test account owns none); `StrikePanel`
      itself is unchanged apart from z-index.
- [ ] Not tested on production.

## Removed on desktop
`ParcelHUD`'s "Extract" / "Develop" shortcuts (both reachable through "Manage Plot") and
"Claim Plot NFT", which never rendered (`GameLayout` passes `nftInfo={null}`).
