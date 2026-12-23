# FRONTIER — Overnight engineering report (2026-12-22)

Author: Claude (overnight engineering lead and independent reviewer). Status: **complete for this session** (2026-12-22). Sections P1–P6 below hold the details.

## Morning summary

**1. Executive summary.** #314 passed a wider QA pass (desktop, tablet, reduced-motion mobile, rapid input, repeat requests, reload) with no defects in its scope and is still held for your playtest. Codex's Genesis engine passed 17 independent acceptance tests I wrote (10,000 synthetic generations, Guardian alias, budget, bounds, evolution caps, modifier curve, and a one-time-generation contract for unit B). The integrity investigation found real economy display defects: **Command Center and Inventory overstate claimable ASCEND by ~49%** and four surfaces show a stale ASCEND/day; the plot card's yields are invented constants; the Commander's displayed defence bonus has no effect in combat. Performance was measured on this PC's real GPU: Frontier runs ~58 FPS idle and ~35 FPS in close-up/flight; the "Planetary Lab is faster" impression comes only from software rendering, because Frontier draws ~736,000 vertices per frame. The full game state is a 14 MB JSON refetched every 30 s. No code was changed overnight; no PR opened or merged.

**2. What you can play now.** #314 at http://localhost:5000: Commander → Show on Globe with lock-on brackets, ↩ Return, View Defenses, Review Resources, Inspect Territory. Walkthrough: `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-pr314-playtest\README.md`.

**3. Local links.** Game: http://localhost:5000 (intro → choose a faction → ENTER THE FRONTIER; no wallet). Planetary Lab: `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_PLANETARY_LAB.html`. Genesis V2: `FRONTIER_AUDIT_OUTPUT/CODEX_GENESIS/DNA_PROFILE_PROTOTYPE_V2.html`.

**4. Screenshots and recordings** (`C:\Users\domin\Documents\FrontierEvidence\`): `2026-12-22-pr314-playtest\` (demo video + 13 screenshots + README) · `2026-12-22-overnight\qa314\` (9 QA screenshots) · `…\perf\` (Lab and Frontier, hardware and software) · `…\ux\` (18 menu screenshots, desktop and mobile).

**5. Bugs discovered and corrected.** Discovered: I-2 plot-card yields, I-3 two production systems unlabelled, I-4 defence wording, I-5 Claim ASCEND without a wallet, I-6 ASCEND double count, I-7 stale ASCEND/day, I-8 Commander defence bonus inert, I-9 two meanings of "upgrade", plus UX items in P5. Corrected overnight: none — the #314 scope had no new defects, PR slots are full (#302, #314) with the next reserved for Genesis, and the ASCEND fixes sit next to economy display, which you reserved.

**6. Exact test results.** #314 QA: every check passed (table in P1). Genesis: 17/17 (`node --test` on `CLAUDE_GENESIS_ACCEPTANCE/*.test.mjs`); Codex's own: TS parity 15 vectors + 5,000 profiles, Python 12/12; independent spec recomputation 15/15. #314 (earlier): CI green on `c4e9473`; 134 tests in affected files; client suite 110 files / 659 tests.

**7. Performance.** See P4: hardware 58.1 FPS idle (1% low 29.9), 34.5 during flight (1% low 10), 36.8 at the plot; software 1.2 FPS idle. ~736k vertices and 24–33 draw calls per frame; Lab 404 vertices, 101 draw calls.

**8. Commander Genesis readiness.** Engine (unit A) ready to port: verified independently. Unit B's rules are set (owner decisions) and testable: contract tests and the response-path list exist. Blocked only on a PR slot and the checkout hand-over after your #314 decision.

**9. Mining and economy.** Balances agree across all surfaces (448/153/988, ASCEND 68.66). Displayed rates and projections do not (I-2, I-3, I-6, I-7). Collect-minerals totals match plot stores exactly (160/74/25).

**10. Security and privacy.** Genesis seed exposure path confirmed in code (`scopeGameStateFor`); fonts blocked by CSP; no wallet requests in any wallet-free run; no page errors; dev and MCP paths listed for the seed test.

**11. Main integration readiness.** `main` `c1dae3d` is green-compatible; #314 can merge after your playtest (CI green, review clean of important findings, browser-verified). #302 remains owner-held.

**12. Owner decisions outstanding.** (a) Playtest and approve #314. (b) Approve an ASCEND display correction unit for I-6/I-7 (display only, no economy change). (c) Whether the Commander's defence bonus should do something or stop being shown (I-8). (d) Whether to merge the two production displays or label them (I-3). (e) Hosting of fonts (self-host vs CSP).

**13. Ten highest-value recommendations.**
1. Fix the ASCEND double count and stale per-day rate (I-6/I-7) with a Command Center = header test.
2. Stop refetching the 14 MB world every 30 s; rely on WebSocket deltas and a compact plot format.
3. Cut per-frame geometry (cull the far hemisphere, coarser plots at orbit) toward <200k vertices.
4. Render on demand when idle (battery, laptops, phones).
5. Add a software-rendering fallback globe (Lab-style shader) for machines without GPU acceleration.
6. Replace the plot card's invented yields with the server's yield per action, labelled.
7. Resolve the Commander defence bonus (use it or hide it) before Genesis adds more Commander stats.
8. Fix the top-of-screen banner overlap and the duplicate territory lists.
9. Self-host the UI fonts.
10. Start Genesis unit A in the reserved slot with the independent tests above as acceptance.

**14. Next three playable milestones.**
1. **#314 merged** — cinematic Commander targeting, Return, Defences and Resources in `main`.
2. **Trustworthy economy view** — Command Center, Inventory and header agree on ASCEND and production, with labelled units (I-2/I-3/I-6/I-7).
3. **Begin Genesis (units A–C)** — a player picks a doctrine and watches their Commander's DNA constellation ignite, persisted and private, on a smoother globe (payload and geometry optimizations).

## Checkpoint
| # | Milestone | Status |
|---|---|---|
| P1 | #314 QA | done (no defects in #314 scope; 2 observations) |
| P2 | Commander Genesis independent validation and V2 review | done (17/17 independent tests) |
| P3 | Gameplay integrity investigation | done (9 findings; several systems not traced, listed) |
| P4 | Cinematic performance investigation | done (hardware and software measured) |
| P5 | UX and visual review | done (18 screenshots, 10 items) |
| P6 | Integration freshness inventory | done |

End state: game healthy at http://localhost:5000 (#314 build); checkout clean on `feat/globe-return-viewpoint`; open PRs #302 and #314 (none opened, merged or changed overnight); no code changed; RAM 2.3 GB free; disk 3.5 GB free (down from 5.5 GB; overnight evidence is 0.11 GB, the rest was not traced); one non-headless Playwright Chrome window (pid 4648, started 2026-12-21 06:33) predates this session and was left running.

Start state: `main` `c3d12f8`; open PRs #302 (financial, owner-held) and #314 (held for owner playtest, head `c4e9473`); game at http://localhost:5000 served from #314's build; checkout clean on `feat/globe-return-viewpoint`. Resources at start: 1.7 GB RAM free of 15.9, 5.5 GB disk free.

## P1 — #314 QA (headless Chromium, software WebGL, wallet-free)
Evidence: `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-overnight\qa314\`.

| Check | Result |
|---|---|
| Wallet-free entry (intro → faction → ENTER THE FRONTIER) | pass, desktop/tablet/mobile; no wallet requests |
| Commander question → Show on Globe | pass |
| Show on Globe pressed 3 times rapidly | pass: one flight, Return available, no errors |
| Return pressed twice rapidly | pass: second press ignored (button already gone), camera at orbit |
| View Defenses, then View Defenses again after scrolling away | pass: highlight both times, card scrolled back into view |
| Reload | pass: back in game at `/game`; previous selection restored and flown to, so Return correctly shows |
| Ask + Show on Globe after reload | pass |
| Tablet 768×1024 | pass: Return visible after the flight; no horizontal overflow |
| Mobile 390×844, reduced motion | pass: on the plot within 400 ms; Return hides after use; no horizontal overflow |
| Page errors | none |

Observations (not #314 defects):
1. Under heavy machine load the first desktop question took 43 s (above the 30 s ask bound); the late refresh still delivered the answer. Players on slow machines can see the timeout notice.
2. Console errors on every load: Google Fonts stylesheets blocked by the content-security policy (the UI falls back to system fonts), one 401 and several 404 responses. See P5.

## P2 — Commander Genesis independent validation
Owner: Codex (sole implementation owner). Claude did not change Codex's engine or fixtures.

Independent tests: `FRONTIER_AUDIT_OUTPUT/CLAUDE_GENESIS_ACCEPTANCE/` — run `node --test FRONTIER_AUDIT_OUTPUT/CLAUDE_GENESIS_ACCEPTANCE/engine.acceptance.test.mjs FRONTIER_AUDIT_OUTPUT/CLAUDE_GENESIS_ACCEPTANCE/genesis-service.contract.test.mjs`. **17/17 pass.**

| Requirement | Evidence |
|---|---|
| Five archetypes, ten traits in fixed order, budget 500, bounds 10–90 | engine tests 1–2 |
| 10,000 synthetic generations: 500 total, 10–90, within ±3 of template, deterministic | engine test 3 |
| Variety within an archetype (500 seeds → >100 distinct) | engine test 4 |
| Guardian ≡ Sentinel for the same seed, any casing/spacing | engine test 5 |
| Tiers and unknown names rejected; only 32-byte seeds | engine tests 6–7 |
| Validation: totals, length, fractions, range | engine test 8 |
| Evolution zero-sum; 2/month and 5/prestige caps | engine test 9 |
| Modifier: 0 at 50, symmetric, monotone, diminishing, ±800 bp | engine test 10 |
| One-time generation under 20 concurrent requests; retry with another doctrine returns the first DNA; only the owner; legacy fields unchanged; no seed in owner/public views; rivals see no DNA | contract tests 11–17 (runnable against Codex's unit-B service via `runGenesisContract`; currently run against a labelled test double that delegates to Codex's engine) |
| Codex's own checks | TS parity 15 vectors + 5,000 profiles; Python 12/12; independent spec recomputation 15/15 |

Persistence, restart, Postgres uniqueness and real response-path leak tests cannot run until unit B exists; the paths are listed in `CLAUDE_GENESIS_INTEGRATION_REVIEW.md` §3b.

### V2 prototype review — making production more cinematic
The V2 dossier is strong as an information design (clear 500-point budget, honest "simulation only" labelling, good doctrine comparison). As a *ceremony* it is a static long scroll. Recommendations for unit C:
1. Stage Genesis as sequential full-screen beats (doctrine → confirm → reveal → introduction) instead of one scrolling page; the dossier becomes the post-Genesis profile.
2. Turn the radar into a true constellation: ten trait "stars" that ignite one by one during the reveal, with lines drawing the profile shape; keep the radar as the static/reduced-motion form.
3. Theme with the player's faction colour (KRONOS, NEXUS-7, …), not the single olive palette, so the Commander feels like part of the player's side.
4. Doctrine choice: show strengths, trade-offs and one sample in-world line per doctrine side by side, then a deliberate "hold to confirm" with the words "This cannot be changed".
5. Reveal sequencing: portrait fades in from silhouette, name typed, doctrine seal stamps, then traits — total under 6 s, skippable.
6. Mobile: full-bleed portrait with a swipeable doctrine carousel; the 500 bar and trait list in a bottom sheet; confirm button fixed at the bottom.
7. Finish in the Tactical Terminal: the Commander's first line addresses the player by faction and names its doctrine.
8. Pre-Genesis legacy state: a dim, unlit constellation labelled "DNA not seeded" with a single "Begin Genesis" call to action.

## P3 — Gameplay integrity
Data: dev session for player OwnerTest (`170355f0…`) on the local stack; API responses for territory, player, game state and Commander briefing captured at the same moment.

| # | Finding | Evidence | Severity |
|---|---|---|---|
| I-1 | Balances agree everywhere | iron 448, fuel 153, crystal 988, ASCEND 68.66 identical in `/api/game/player`, `/api/territory`, `/api/game/state`, Commander briefing | — (good) |
| I-2 | **Plot card yields are invented client-side constants** | `SelectedPlotPanel.tsx:266-274` shows `richness × 0.01 / 0.008 / 0.005` (plot #1211: 0.72 / 0.58 / 0.36, no unit). The server's mining yield is `BASE_YIELD (20/12/4) × biome × richness` (`db.ts` `mineResources`; `schema.ts:623`): for #1211 (mountain, ×2.0/×0.4/×0.5, richness 72) one mine gives 28 iron, 3 fuel, 1 crystal (stored 29/3/1). Base production is a third figure: 11.52 iron, 1.6 fuel, 0.36 crystal per minute (`/api/territory`). | high (misleading numbers on a primary card) |
| I-3 | **Two production systems shown without distinction** | Parcel mining stores (`ironStored` etc., MINE RESOURCES) and Living Territory base production ("waiting (limit 500)") are separate pools; the UI shows both with no explanation | medium |
| I-4 | **Defence wording conflicts** | Plot terminal calls defence level 1–2 "undefended" (`server/engine/narrative/plotTerminal.ts:40-44`); the territory Defences card shows "Secure" (not under attack) for the same plot | low |
| I-5 | **Claim ASCEND unusable without a wallet** | `GameLayout.tsx` `handleClaimAscend` rejects when not wallet-connected, yet the button shows for wallet-free players | medium (wallet-free playtests) |
| I-6 | **Command Center and Inventory overstate claimable ASCEND by ~49% (double-counted accrual)** | The server already overlays live accrual into `ascendAccumulated` on every state read (`server/storage/db.ts:530`, `computeLiveAscendAccrued`, `game-rules.ts:180-188`). The header uses that value (`GameLayout.tsx:678`: 517). Command Center (`CommandCenterPanel.tsx:27-30`, `:414`) and Inventory (`InventoryPanel.tsx:54`, `:193`) add `days since last claim × ascendPerDay` **again**: 770.4 for the same player at the same moment (+252.8). Plot #1211: server 58.5, client 117.1 (1.17 days counted twice). | high (players see ASCEND they cannot claim) |
| I-7 | **Displayed ASCEND/day is a stale column** | `parcels.ascendPerDay` is rewritten only on a claim (`db.ts:1221`); default 1. Live accrual uses `calculateAscendPerDay(improvements)`. Of 13 plots, 9 show `1.0/day` while accruing like the others (same 33.8 accumulated as a plot showing 50/day). Shown in Command Center (`:110`), Inventory (`:109`), globe HUD (`GlobeHUD.tsx:288`), Land sheet (`LandSheet.tsx:153`). | high (wrong rate on four surfaces) |
| I-8 | **Commander "Defense +N" has no effect** | `AvatarCard.tsx:97-99` shows `+defenseBonus`; NFT metadata publishes it (`routes.ts:1297`); battle code reads only `commander.attackBonus` (`server/engine/battle/profileAdapter.ts:263`, `snapshotReplay.ts:314`); no server combat path reads `defenseBonus`. | medium (a stat that does nothing) |
| I-9 | **Two meanings of "upgrade"** | The Commander's "what can I afford" answer uses legacy parcel upgrades (`UPGRADE_COSTS` defence/yield, `commanderAnswers.ts`), while the base panel uses building upgrades with different costs | low |

Fix guidance for I-6/I-7 (display only; not changed overnight because it sits next to ASCEND): show the server's `ascendAccumulated` directly (it is already live), and expose a server-computed `liveAscendPerDay` (from `calculateAscendPerDay`) instead of the stored column; add a test that the Command Center total equals the header total for the same state.

Not traced in depth tonight (no claims made): subplots, terraforming, weapon modifiers, NFT delivery (PR #302 territory, financial and owner-held), extraction-queue timing.

### P3 addendum (2026-12-22, read-only, main `c1dae3d`): mining bonuses
The mining yield (`server/storage/db.ts:818-820`, mirrored in `mem.ts:371-373`) is `BASE_YIELD × biome × richness × influence × parcel.yieldMultiplier × satellite`. Applied: the "yield" improvement (+0.2 multiplier, `db.ts:1288`), satellites, AI Lab cooldown.
| # | Finding | Evidence |
|---|---|---|
| I-10 | **Subplot faction bonus is inert.** Assigning an archetype computes and returns `factionBonus` (e.g. SPECTRE +15% "extraction yield", KRONOS +25% fortress defence) and broadcasts it, but no yield, production or defence calculation reads it. | `shared/schema.ts:943-948`; `db.ts:2734`; `routes.ts:3951-3967`; no other references |
| I-11 | **Extraction Complex branches do nothing.** "Iron Operations / Fuel Refining / Crystal Processing" ("Mine more iron", …) exist only in their definition. | `shared/subplotArchitecture.ts:322-345`; no references elsewhere |
| I-12 | **Unpowered-structure penalty never applies.** `computeGridPowerDependency()` ("used by the game engine to apply offline penalties") has no callers; `shared/energyGrid.ts:12` calls it "the production power-dependency path", which is stale. | `game-rules.ts:376-395`; grep: no callers |
Same pattern as I-8 (Commander defence bonus): a number promised to the player with no effect. Recommendation: before Genesis adds Commander modifiers, decide per item to wire it (with a test that the yield changes) or stop displaying it. No code changed.

## P4 — Cinematic performance (measured)
Method: one headless Chromium, 1440×900 unless noted, 10 s idle windows, 4 s during a Show on Globe flight, 6 s at the plot. Frame times from `requestAnimationFrame`; draw calls and vertices from wrapped WebGL draw functions; long tasks from `PerformanceObserver`. Both renderers were measured: **hardware** = ANGLE Direct3D 11 on this PC's Intel HD Graphics 530; **software** = SwiftShader (what the earlier headless screenshots used). Evidence: `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-overnight\perf\`.

| Scene | Renderer | Avg FPS | 1% low FPS | Draw calls/frame | Vertices/frame | Long tasks (ms in window) | JS heap |
|---|---|---:|---:|---:|---:|---|---:|
| Planetary Lab idle | hardware | 31.5 | 20 | 101 | 404 | 0 | 10 MB |
| Planetary Lab idle | software | 60.0 | 59.5 | 101 | — | 0 | 14 MB |
| Frontier idle | hardware | 58.1 | 29.9 | 24 | 735,868 | 1 (52) | 68 MB |
| Frontier during flight | hardware | 34.5 | 10 | 33 | 730,012 | 3 (305) | 64 MB |
| Frontier at plot | hardware | 36.8 | 20 | 28 | 723,621 | 1 (60) | 64 MB |
| Frontier phone viewport (390×844 @3x, emulated on this PC) | hardware | 58.7 | 30 | 26 | 736,713 | 1 (57) | 70 MB |
| Frontier idle | software | 1.2 | 1.0 | 25 | — | 11 (9,701) | 93 MB |
| Frontier during flight | software | 0.9 | 0.6 | 33 | — | 4 (4,694) | 67 MB |

What explains "the Lab is faster than the real globe":
- The Lab draws its planet almost entirely in a pixel shader on a few hundred vertices: cheap geometry, fill-rate bound (31 FPS on this GPU at 1440×900).
- Frontier submits about **736,000 vertices every frame** in 24–33 draw calls, including the hemisphere facing away from the camera. A GPU copes (58 FPS idle); software rendering does not (about 1 FPS). The Lab only looks faster without a GPU.
- Frontier entry takes about 21 s from page load to a ready HUD in both renderers (dominated by data load, not rendering).
- The full game state is **14.2 MB of JSON, 14.15 MB of it plots** (21,000 plots × ~707 bytes, ~50 small fields each). It is refetched every 30 s (`useGameState.ts:13`) and after many actions via cache invalidation, although a WebSocket delta feed exists. Parsing it is a main-thread cost.
- Close-up and flight views drop to ~35 FPS with long tasks of ~300 ms during the flight.
- Not measured: real phone hardware, texture memory (the upload counter could not read sizes), GPU timing.

Five highest-impact optimizations (each to be measured before and after):
1. **Stop shipping the whole world on a timer.** Rely on the WebSocket deltas; refetch the full state only on reconnect; send plots in a compact form (only changed or visible fields). Target: no 14 MB parse during play.
2. **Cut per-frame geometry.** Cull the far hemisphere and frustum, and use coarser plot geometry at orbital distance (the camera is far from most of the 21,000 plots). Target: under 200k vertices per frame at orbit.
3. **Render on demand when idle.** The globe renders continuously at ~58 FPS while nothing moves; switch R3F to on-demand frames (invalidate on camera, animation and data changes). Saves battery on phones and laptops.
4. **Remove the main-thread stall at selection and flight start** (~300 ms of long tasks): profile React re-renders on selection (plot card, territory queries, terminal) and defer non-visible work.
5. **A software-rendering fallback.** Detect a software renderer (e.g. SwiftShader in the WebGL renderer string) or sustained FPS under 10, and switch to a lightweight shader globe like the Lab's, so machines without GPU acceleration stay playable.

## P5 — UX and visual review (before-state)
Evidence: `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-overnight\ux\` — 12 desktop screenshots (game + 11 rail tabs: War, Armory, Academy, Commander, Inventory, Rankings, Trade, Factions, Markets, Economy, Intel) and 6 mobile (game + Battles, Armory, Inventory, Commander, More). Hardware renderer. All tabs opened; no horizontal overflow on any; no page errors.

Prioritized improvements:
1. **ASCEND figures disagree on screen** (see I-6/I-7): header "Claim 522"; Command Center and Inventory show plot #1211 at "117.7536 ASCEND accumulated/pending" (server: ~58.5) and "1.0/day" on 9 of 13 plots. Fix the data first; then show two decimals at most (currently four).
2. **Top-of-screen overlap**: the Mission card sits on top of the event card ("Atmospheric Burst"/"EMP storm") and the "Opt in to ASCEND token (ASA #1005)" banner on desktop and mobile; text from the cards behind shows through. Stack them in one column or queue them.
3. **Duplicate territory lists**: with Inventory open, the left Command Center and the right Inventory rail show the same 13-territory list side by side; the left panel is cramped (Mine buttons repeat per plot). Make one the list and the other the summary.
4. **Fonts blocked**: the content-security policy blocks the Google Fonts stylesheets (Orbitron, Chakra Petch, Inter) on every load; no web font face loads (`document.fonts` loaded = none). The look depends on what the player's machine has installed. Self-host the fonts or allow the font origins in the CSP.
5. **Plot card numbers** (I-2): "IRON 0.72 / FUEL 0.58 / CRYSTAL 0.36" are client constants with no unit; replace with the server's mining yield per action (28/3/1 for #1211) and label the unit.
6. **Mobile header clipping**: at 390 px the wallet/ALGO pill is cut off at the right edge ("0.00 ALG…").
7. **Claim ASCEND for wallet-free players** (I-5): the button is shown but the action requires a wallet; hide it or explain "connect a wallet to claim".
8. **Defence wording** (I-4): "undefended" (plot terminal) vs "Secure" (territory card) for the same level-1 plot.
9. **Noise requests on load**: `401 /api/auth/me` (expected for wallet-free sessions, but logged as an error) and `404 /api/nft/plot/<id>` for plots without NFTs; return 200 with an empty result instead.
10. **Mobile terminal and tabs (needs a manual check)**: with the Commander terminal open, tapping MORE left INVENTORY highlighted and the terminal on top in one run; the run's own taps may have opened the terminal, so this is unconfirmed.

Mining-queue and NFT-queue feedback, the detachable Command Center and loading transitions were not exercised beyond the screenshots above.

## P6 — Integration freshness (checked 2026-12-22)
- `main`: `c1dae3d` (session-log commit after #313 `c3d12f8`). #314's base predates it; only docs differ.
- **Open PRs (2/2):** #302 (financial, owner-held, last updated 2026-12-21) · #314 (held for owner playtest, CI green on head `c4e9473`, last review: no important findings).
- **Merged this session:** #312 (Show on Globe, bounded asks, clock-timed and reduced-motion flight), #313 (two-PR policy, non-blocking CI).
- **Unmerged work:** #314 (lock-on, Return, View Defenses/Review Resources); monitor helper (`scratchpad/tooling/wait-for-op.mjs`, its own future PR, lower priority).
- **Prototypes awaiting integration** (`FRONTIER_AUDIT_OUTPUT/PROTOTYPES/`): Planetary Lab, Combat Lab, Developer Studio, Economy Lab, Genesis Lab, Territory Lab, War Room; Codex Genesis V2 (`CODEX_GENESIS/DNA_PROFILE_PROTOTYPE_V2.html`); Secure Token Harness (`SECURE_HARNESS/`, not reviewed tonight).
- **Stale documentation:** root `AGENTS.md` (Codex reports it stale; untracked, other agents' file); Codex's `IMPLEMENTATION_HANDOFF.md` and `MIGRATION_PREP.md` (pin `11eb5b4`, list #313 as open, say Claude has uncommitted changes — corrected in `CLAUDE_CODEX_GENESIS_COORDINATION.md`); root `CLAUDE.md` says server tests "244/244 last green" (now ~900); `docs/HANDOFF.md` NEXT still leads with the duplicate-ASA unit (financial, owner-held).
- **Conflicting assumptions:** Kilo's Phase 6A matrix (1,000-point reading, non-zero biases, five tiers) vs Codex's validated v1 spec (500, zero-sum, five archetypes separate from three tiers) — Codex's is authoritative; client ASCEND projection vs server live accrual (I-6); two production systems shown as one (I-3).
- **Outstanding security findings:** Genesis seed exposure path (`scopeGameStateFor` passes every player's `commanders` — must be designed out in unit B); fonts blocked by CSP (functional, not a vulnerability); the earlier owner action to rotate the exposed GitHub token from PR #278 (carried in the baton, not re-checked); Kilo's Phase 5 proxy allowlist note (prototype proxy, not in this repo).
- **Missing acceptance tests:** camera-hook and panel wiring (no hook/component test harness); Command Center vs header ASCEND equality; Genesis unit B persistence, restart, Postgres uniqueness and response-path leak tests (written as a contract, waiting for the service); real-phone and GPU-browser runs.
- **Recommended next units:** Genesis unit A (Codex, reserved slot) · ASCEND display correction (I-6/I-7, owner approval needed as it touches ASCEND display) · state payload and render-on-demand performance unit.
