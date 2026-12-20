# Audit — fix/ui-consistency-pass (roadmap M2-6)

## Changes
- War Room battle countdowns and AI attack locks use `serverNow()`, not the device clock.
- The Help popup links to `/admin`. The page already requires the admin key server-side;
  the link only makes it findable. The Help button is desktop only.
- `index.html` shows a loading screen until React mounts.
- The blank-page safety net counted any child of `#root` as "rendered", which the loading
  screen would have satisfied, so it now ignores `#boot-loading`.

## Checklist
- [x] Tests written first and failed, then passed (`client/tests/ui-consistency.spec.tsx`).
      The safety-net guard is checked as text: running the script from a string in the test
      raised a CodeQL code-injection alert. Its behaviour was checked in the browser.
- [x] `check` exit 0; client 576 passed; server 747 passed / 26 skipped; coverage gate
      passed (94.64% lines); `build` exit 0.
- [x] Local browser: loading screen appears and is replaced; with the app script blocked
      the "failed to load" message still appears; Help link opens the admin key prompt.
- [x] No funds, ASA, auth, globe or server code.
- [ ] Countdowns checked by test only (no active battle in the browser run).
- [ ] Not tested on production or on a phone.
