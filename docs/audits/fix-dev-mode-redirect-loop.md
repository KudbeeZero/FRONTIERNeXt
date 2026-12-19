# Audit — dev-mode reload loop

**Verdict: PASS** (self-audit, client entry-gate unit)

## PR / branch / commit
Branch `fix/dev-mode-redirect-loop`, based on `357b432`.

## Claims vs evidence
| Claim | Evidence | Status |
|---|---|---|
| A dev visitor with no session was redirected to `/` from the screen `/` renders | pre-change `GameLayout.tsx` entry gate; `App.tsx` route `/` | ✅ |
| Redirect removed, wallet gate renders under the faction picker | `client/src/components/game/GameLayout.tsx` | ✅ test-backed |
| Regression test fails before, passes after | `client/tests/gamelayout-entry.spec.tsx`: old code called `location.replace` once | ✅ |
| Picker → Enter → Skip reaches the game | headless Edge/Chrome run against a local server | ✅ local only |

## Tests
`check` exit 0; `test` 80 files / 545 passed; `test:server` 719 passed, 26 skipped. Tests ran in a scratch copy with Windows binaries re-enabled.

## Scope creep
None: component, its spec, baton, this audit, session note.

## Untested assertions
A dev visitor who already chose a faction but lost the session now sees the wallet gate instead of looping. Not exercised in a browser.

## Security
Removes a client redirect only. No server auth, funds, ASA or secret change.

## What I could NOT verify
The live site (Fly suspended). `fly.toml` builds with `VITE_DEV_MODE='true'`, so the loop likely affected it.
