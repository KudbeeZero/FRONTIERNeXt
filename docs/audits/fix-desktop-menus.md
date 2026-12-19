# Self-audit — fix/desktop-menus

## Verdict
PASS. Client-only UI changes. No server, funds, ASA, auth, globe or combat code.

## Claims vs evidence
| Claim | Evidence |
|---|---|
| Side-panel tab names are not cut off | ✅ browser at 1366x650 |
| Activity-log button no longer covers the side panel | ✅ browser: button right edge 1062, panel left edge 1078 |
| Academy cards are readable | ✅ browser screenshot |
| Help opens a popup and closes with Escape | ✅ browser |
| Popup is above the Mission banner | ✅ browser: element at the banner position is the popup |
| A failed `/api/economics` is an error, not data | ✅ `desktop-menus.spec.tsx` (503 rejects, 200 resolves) |
| `/landing`, `/privacy-policy`, `/info/gameplay`, `/info/economics` load without chain config | ✅ browser |

## Tests
- `run check`: exit 0.
- Client: 81 files / 549 tests passed.
- Server: 719 passed, 26 skipped.
- `vite build`: exit 0.
- Client tests and build ran in a local copy with Windows native binaries re-enabled.
- `desktop-menus.spec.tsx` covers new modules, so it fails on old code only because they did not exist. Layout and stacking changes have no unit test.

## Scope creep
None. One unit: menus, Help popup, and the economics fetch the menus depend on.

## Untested assertions
- The one-line tab descriptions in the Help popup were not checked against every panel action.

## Security
No new inputs, routes, or data sent. The guide link opens a same-origin page in a new tab.

## What I could NOT verify
- Screen sizes other than 1366x650.
- Buttons inside each panel.
- Economy tab with real chain data.
