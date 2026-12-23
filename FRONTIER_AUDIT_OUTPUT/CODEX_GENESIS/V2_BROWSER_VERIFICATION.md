# Commander Genesis V2 browser verification

**Status:** isolated prototype complete; application integration remains blocked until checkout ownership is released.

## Experience

V2 is a static, offline prototype in `DNA_PROFILE_PROTOTYPE_V2.html`. It preserves the original prototype in `DNA_PROFILE_PROTOTYPE.html` and the validated DNA engine. Five original local portrait assets are included under `assets/`: Sentinel, Phantom, Reaper, Architect, and Diplomat. The same page now uses three responsive WebP candidates per portrait while preserving the original PNGs.

The prototype presents each Commander’s identity, faction, rank, level and XP, origin, service history, balanced archetype cards, ten-trait radar and explanations, 500-point budget, profile comparison, illustrative field projections, evolution branches, and example tactical dialogue. The projections are labeled illustrative and do not activate game modifiers. Mathematical diagnostics are behind the Developer Details disclosure. The visible simulation disclosures remain in place. Reduced-motion preference disables the radar sweep.

## Browser results

Ran `node FRONTIER_AUDIT_OUTPUT/CODEX_GENESIS/verify_commander_genesis_v2.mjs` in Node 24.19.0 with isolated headless Microsoft Edge.

- Five portrait assets loaded; all five archetype cards updated name, callsign, role, portrait, profile, and comparison correctly.
- Each archetype retained its exact V1 example vector and totaled 500 points.
- All 10 trait explanation controls, 3 situation controls, 5 evolution nodes, and the Developer Details disclosure worked.
- The same corridor situation produced 5 different dialogue examples.
- Reduced motion reported `animationName: none` for the radar sweep.
- Supporting labels were raised to at least `0.7rem`, and radar labels to `11px`; no clipping appeared at tested widths.
- Desktop 1440×1000, tablet 768×1024, mobile 390×844, and compact mobile 360×800 all had document widths equal to the viewport; no horizontal overflow.
- Cold loads selected 768w hero images on desktop/tablet and 384w images on mobile/compact mobile. Cards advertise 384w/768w/1080w `srcset` candidates.
- Zero external requests and zero browser page errors.

The original V1 regression run, `node FRONTIER_AUDIT_OUTPUT/CODEX_GENESIS/verify_prototype_browser.mjs`, also passed: five selectable archetypes, Guardian alias, modifier samples at 10/50/90, progression steps 0/3/5, tablet/mobile without overflow, and no external requests.

## Rendered evidence

Viewport screenshots are actual 1× browser captures, not enlarged crops. Full-page captures are provided where marked.

| View | Screenshot | Full page |
|---|---|---|
| Desktop 1440×1000 | [desktop](screenshots-v2/genesis-v2-desktop-1440x1000.png) | [desktop full](screenshots-v2/genesis-v2-desktop-1440x1000-full.png) |
| Tablet 768×1024 | [tablet](screenshots-v2/genesis-v2-tablet-768x1024.png) | [tablet full](screenshots-v2/genesis-v2-tablet-768x1024-full.png) |
| Mobile 390×844 | [mobile](screenshots-v2/genesis-v2-mobile-390x844.png) | [mobile full](screenshots-v2/genesis-v2-mobile-390x844-full.png) |
| Compact mobile 360×800 | [compact mobile](screenshots-v2/genesis-v2-mobile-compact-360x800.png) | [compact mobile full](screenshots-v2/genesis-v2-mobile-compact-360x800-full.png) |

The [walkthrough recording](screenshots-v2/commander-genesis-v2-walkthrough.mp4) is a 9.8-second, 8 fps desktop recording from the latest V2 page, showing archetype selection, responsive portrait loading, DNA, evolution, dialogue, and the return to the profile top. The recording script captured 78 frames.

## Addendum: sample identity disclosure

The five V2 Commander dossiers still contain fictional names and example rank, experience, origin and service history. The hero eyebrow now labels them **“Fictional sample profile · not player data”** while preserving the separate “Simulation only · modifiers dormant” disclosure. These sample fields must be replaced with authenticated stored data or “Not recorded” before the profile is integrated into the game.

Browser verification after the disclosure update covered all five selectable archetypes at desktop 1440×1000, tablet 768×1024, mobile 390×844 and compact mobile 360×800. All profile DNA totals stayed at 500 and within bounds; no horizontal overflow, page errors or external requests were observed. Current 1× screenshots are `screenshots-v2/genesis-v2-disclosure-desktop-1440x1000.png`, `screenshots-v2/genesis-v2-disclosure-tablet-768x1024.png`, `screenshots-v2/genesis-v2-disclosure-mobile-390x844.png` and `screenshots-v2/genesis-v2-disclosure-compact-mobile-360x800.png`. Machine-readable result: `screenshots-v2/disclosure-browser-verification.json`. The existing walkthrough predates this label-only change; no new recording was made.

## Math and integration boundary

`python -m unittest -v test_genesis_math.py`: **12/12 passed**. `node --experimental-strip-types verify_typescript_vectors.mjs`: **15 acceptance vectors and 5,000 deterministic simulated profiles passed**. A Node module-type performance warning was emitted; the run passed.

This is not integrated with game persistence or a live Commander. The portraits and all content are fictional prototype examples. No game API, gameplay modifier, combat, economy, ownership, or server-state behavior changed. No live gameplay effect or persistent Commander identity is claimed.

## Frontier MCP

The existing `frontier_mcp.py` stdio registration and seven tools were inspected without reading or passing a session token. The installed Python MCP SDK 2.3.0 completed `ClientSession` + `stdio_client` initialization against the registered script using an isolated environment. The handshake negotiated protocol `2025-11-25`; `tools/list` returned all seven configured tools. No tool was invoked and the game was not required. The unprivileged probe did not respond; the same read-only handshake passed in a user-authorized elevated process. The separate Codex CLI startup still reports `failed to resolve CODEX_HOME` / `Could not find home directory`, so CLI-side registration visibility remains unverified. Authenticated calls and local-game availability remain untested.

## Next integration gate

Read-only GitHub state checked at 2026-12-22 06:36 UTC: live `main` remains `c1dae3d1fd9f9c4508ff4e779f21871c1d50a218`. PR #312 is merged; PR #313 merged at 06:25:52 UTC. PR #302 and PR #314 are open, filling the two-PR limit. PR #314 uses `feat/globe-return-viewpoint` at head `a0f042b8a8ba4aabd130fabf601dce575c446f82`, matching the local HEAD last observed at 06:30 UTC. A Claude process and uncommitted application changes were present; the checkout has not been released. A read-only local `git rev-parse HEAD` at 06:36 UTC stalled and was interrupted without a Git mutation. Do not switch branches, refresh shared refs, create a branch/PR, or edit application files until explicit checkout release and an available PR slot.
