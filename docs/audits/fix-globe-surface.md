# Self-audit — fix/globe-surface

## Verdict
PASS on checks. Merge waits for the owner to approve the look. Client rendering and layout only.

## Claims vs evidence
| Claim | Evidence |
|---|---|
| Plot tiles show their colours | ✅ screenshot before/after removing `vertexColors`; test |
| Planet map art is visible | ✅ screenshot; shader includes `colorspace_fragment` |
| Settings and zoom buttons are clickable at 1366x650 | ✅ browser hit test; settings popover opened |
| Plot label stays small when zoomed | ✅ screenshot |
| Plot click opens a usable card | ✅ screenshot |

## Tests
- `run check`: exit 0.
- Client: 83 files / 555 tests passed.
- Server: 719 passed, 26 skipped.
- `vite build`: exit 0.
- The new globe tests read source text (no WebGL or layout in the test environment); they guard the fix but do not prove the rendering. Screenshots do.

## Scope creep
Hidden-control placement was added mid-unit at the owner's request ("check hidden menues").

## Untested assertions
- Event notice position: no orbital event fired during the browser checks.

## Security
No new inputs, routes or data.

## What I could NOT verify
- A real GPU (checks used software rendering).
- Tiles you own, battles, subdivided plots, fog of war.
- Screen sizes other than 1366x650; mobile.
