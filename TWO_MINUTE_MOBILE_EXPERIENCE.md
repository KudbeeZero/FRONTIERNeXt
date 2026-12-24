# TWO-MINUTE MOBILE EXPERIENCE — FRONTIER

## Target
A player opens the app on their phone (390×844) and accomplishes ≥2 meaningful actions within 2 minutes.

## Current state (from code + API)
- App loads at localhost:5100 in <2s (Vite dev). Production build 3,963 KB (1,107 KB gzip) — acceptable on 4G.
- Main game route `/game` mounts `GameLayout` + `PlanetGlobe` + `TopBar` + `MobilePlotSheet`.
- Auth: dev quick-auth available; wallet flow requires external wallet popup (friction on mobile).

## Two-minute flow assessment
| Minute | Action | Feasible? | Friction |
|---|---|---|---|
| 0:00–0:15 | App load + auth | Yes (dev) / Partial (wallet) | Wallet popup friction on mobile |
| 0:15–0:30 | Faction select (first-time) | Yes | One tap; clear gate |
| 0:30–0:45 | Commander naming | Yes | GamerTagModal; one input |
| 0:45–1:00 | Starter territory claim | Yes | One tap; clear |
| 1:00–1:30 | Mine + collect | Yes | Mine button → wait cooldown → collect; 2 taps + wait |
| 1:30–2:00 | Construct / upgrade | Partial | Requires plot select + type; 3+ taps |

## Verdict
A motivated player can complete **1–2 meaningful actions** in 2 minutes on mobile. Three is possible only if pre-authenticated and with a pre-selected plot. Defensive decisions are not surfaced in the 2-minute window.

## Blockers
1. Wallet popup friction (mobile wallets).
2. No quick-build shortcut from the mobile sheet.
3. No "what happened while away" summary (returning players lose context).
4. Panel overlap can hide the primary action.

## Recommendations (ranked)
1. Promote collect + mine to a persistent top-bar quick action (1 tap).
2. Add a "quick build" button to MobilePlotSheet.
3. Surface a 3-line returning-player summary on load.
4. Add a mobile defense shortcut (deploy drone / deploy defense) to the sheet.
5. Reduce panel overlap via docking (frontier-ui skill).
