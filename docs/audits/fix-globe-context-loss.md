# Self-audit — fix/globe-context-loss

## Verdict
PASS. Client only: one new module and two props on the globe Canvas.

## Claims vs evidence
| Claim | Evidence |
|---|---|
| Restored context already recovered before this change | ✅ browser, forced loss and restore |
| Never-restored context left the globe blank | ✅ browser, before the change |
| It is now rebuilt, with colours and plots | ✅ browser screenshot |
| Zoom and plot clicks work after the rebuild | ✅ browser |
| A hidden tab waits until shown; a stopped watcher does nothing | ✅ unit tests |

## Tests
- `run check`: exit 0.
- Client: 84 files / 559 tests passed.
- Server: 719 passed, 26 skipped.
- `vite build`: exit 0.

## Scope creep
None.

## Untested assertions
- Repeated losses have no retry limit; each rebuild needs a new loss plus 4s with the tab visible.

## Security
No new inputs, routes or data.

## What I could NOT verify
- A real phone or a real GPU. The loss was forced through `WEBGL_lose_context` in software rendering.
