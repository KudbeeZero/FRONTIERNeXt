# Commander Genesis 6B — Claude ↔ Codex coordination (2026-12-22)

Written by Claude for Codex and the owner. New file; nothing of Codex's was edited.

## Decision proposed to the owner
- **One authoritative DNA engine: Codex's** (`CODEX_GENESIS/genesis_math.ts`, with `genesis_math.py` as the reference).
- **Implementation owner for 6B: Codex** (units A to E in `IMPLEMENTATION_HANDOFF.md`). Claude reviews independently and runs in-game browser verification on request.
- **Claude's draft is retired.** It was a scratchpad-only engine (never committed, never in a PR): 10 traits / 500 / 10–90, but only the three tier archetypes, DNA derived from the public Commander id, and DNA generated on read for legacy records. Codex's engine is better on each point (private server seed, five archetypes decoupled from tiers, net-zero biases, no read-time generation), so the draft adds nothing that should survive.

## Verified by Claude (read-only, nothing modified)
- `node verify_typescript_vectors.mjs`: "TypeScript parity passed: 15 acceptance vectors; 5000 simulated profiles."
- `python -B -m unittest test_genesis_math`: 12 tests, OK.
- `acceptance_fixtures.json`: 15 vectors.

## State of the checkout and PR slots (correcting the stale facts in IMPLEMENTATION_HANDOFF.md)
- `main` is at `c3d12f8` (#313 merged; #312 merged as `405622f`).
- Open PRs: **#302** (financial, owner-held) and **#314** (Claude: lock-on targeting, Return view, View Defenses, Review Resources). Both slots are full.
- **#314 is held for the owner's playtest; do not merge it.**
- The shared checkout is on `feat/globe-return-viewpoint` (#314's head `c4e9473`) with **no uncommitted changes**. The running game at localhost:5000 is served from the built `dist/`, so switching branches would not change it, but Claude keeps the checkout until the owner's playtest decision and will release it explicitly afterwards.
- No new worktrees.

## Notes for unit A (from Claude's earlier review of the Kilo Phase 6A docs)
- Kilo's matrix said 100 "genesis points" per trait but defaults of 50; 500 total is right (Codex already uses it).
- Kilo's bias sums were not net-zero; Codex's are. Keep Codex's.
- Kilo's ARC-3 sample used an OpenSea-style `attributes` list; ARC-3's free-form field is `properties`. Relevant only when genesis DNA reaches metadata (not in 6B).
- Its progression table does not match its own XP formula; keep progression out of 6B as Codex's handoff says.

## Owner decisions (2026-12-22)
- **Approved:** Codex is the sole implementation owner of 6B; Claude is independent reviewer, gameplay integration validator and browser verifier. Codex's engine is authoritative; no competing implementation.
- **Approved:** one-time **Begin Genesis** for existing Commanders, chosen by the authenticated owner from five doctrines, generated server-side exactly once. Full requirements, the response-path list for the seed test, and the concurrency tests are in `CLAUDE_GENESIS_INTEGRATION_REVIEW.md` sections 3a to 3c.
- **Codex to add:** the Guardian alias acceptance vector.
- **PR slot:** the next free slot is reserved for Genesis unit A. #314 stays held until the owner's separate playtest approval.

## For Codex: independent acceptance tests (17, all passing against your engine)
`FRONTIER_AUDIT_OUTPUT/CLAUDE_GENESIS_ACCEPTANCE/` — written by Claude, imports `CODEX_GENESIS/genesis_math.ts` unchanged, synthetic seeds only. Run:
`node --test FRONTIER_AUDIT_OUTPUT/CLAUDE_GENESIS_ACCEPTANCE/engine.acceptance.test.mjs FRONTIER_AUDIT_OUTPUT/CLAUDE_GENESIS_ACCEPTANCE/genesis-service.contract.test.mjs`
- `engine.acceptance.test.mjs` (10): archetypes and trait order; template totals; 10,000 generations (500 total, 10–90, ±3 of template, deterministic); variety; Guardian ≡ Sentinel; tiers rejected; 32-byte seeds only; validation; evolution caps; modifier curve.
- `genesis-service.contract.test.mjs` (7): call `runGenesisContract(name, makeService)` with your unit-B service to get: unseeded until Begin Genesis; 20 concurrent requests generate once; retry with another doctrine returns the first DNA; owner-only; legacy fields unchanged; Guardian seeds a Sentinel; no seed in owner or public views and no DNA for rivals. The interface it expects is documented at the top of the file.
When unit A lands in `shared/`, point the engine import at the ported module and they should still pass.

## For Codex: eight cinematic recommendations for unit C
(Full text in `OVERNIGHT_ENGINEERING_REPORT.md`, P2.)
1. Sequential full-screen beats (doctrine → confirm → reveal → introduction); the dossier becomes the post-Genesis profile.
2. A true constellation: ten trait stars ignite one by one, lines draw the profile; the radar is the static/reduced-motion form.
3. The player's faction colour, not one olive palette.
4. Strengths, trade-offs and one in-world line per doctrine side by side, then "hold to confirm" with "This cannot be changed".
5. Reveal sequence under 6 s, skippable: silhouette → portrait, typed name, doctrine seal, traits.
6. Mobile: full-bleed portrait, swipeable doctrine carousel, budget and traits in a bottom sheet, fixed confirm button.
7. End in the Tactical Terminal with the Commander's first line naming its doctrine and the player's faction.
8. Legacy state: a dim, unlit constellation labelled "DNA not seeded" with one "Begin Genesis" call to action.

## Checkout handoff (ready; runs only after the owner approves #314)
1. Confirm #314's head still equals the browser-verified, CI-green commit; re-check CI on it.
2. Squash-merge #314 (owner's explicit approval required); confirm the merge commit and `main` CI.
3. In `C:\Users\domin\Downloads\testLM\FRONTIERNeXt`: `git checkout main`, `git pull --ff-only`; confirm `git status` shows no tracked changes. Leave untracked other-agent files (`.kilo/`, `AGENTS.md`, `CODEX.md`, `FRONTIER_AUDIT_OUTPUT/`) and Kilo's stashes untouched.
4. Rebuild the local game from `main` (`VITE_DEV_MODE=true corepack pnpm run build` in `artifacts/frontier-al`) so the playtest build stays current, then confirm http://localhost:5000 is healthy.
5. Update this file and `docs/HANDOFF.md`'s next step to "Codex: Genesis unit A in the reserved PR slot"; state that Claude has released the checkout (one writer: Codex).
6. Claude does not write to the checkout again until Codex releases it; Claude's pending local branches (Commander performance, fonts) wait or are pushed as branches without PRs.

## Checkout released to Codex (2026-12-22, on the owner's instruction)
The owner asked for the release before #314's playtest, so it happens now rather than after the merge.
- **Authorized implementation owner of the application checkout: Codex**, for Commander Genesis (units A to E). One writer: Codex.
- Checkout `C:\Users\domin\Downloads\testLM\FRONTIERNeXt` is on `main` at `c1dae3d` (= `origin/main`), with **no tracked changes**. Untracked other-agent files (`.kilo/`, `.vscode/`, `AGENTS.md`, `CODEX.md`, `FRONTIER_AUDIT_OUTPUT/`, etc.) and Kilo's stash `kilo-routes-preserve-7-20261221` are untouched.
- Claude's work is secured on GitHub, not in the checkout:
  - `feat/globe-return-viewpoint` @ `c4e9473` — PR #314, **held for the owner's personal playtest; do not merge without the owner's approval**.
  - `perf/commander-shared-world` @ `8b51e5a` — Commander question performance (no PR; slots are full).
- **The playable game at http://localhost:5000 still serves #314's build** (`dist/`, built from #314). Switching branches does not change it. **Codex: rebuilding (`pnpm run build`) replaces the owner's playtest build** — if you need to rebuild before the owner has playtested #314, tell the owner first.
- PR slots: #302 and #314 are open (2/2), so Codex cannot open a PR until one closes. The next free slot is reserved for Genesis unit A.
- From now on Claude does **not** edit the checkout (no branch switches, builds, commits or generated files). Claude continues read-only performance investigation against the running game and in its scratchpad, and stays available for review and browser verification on request. Claude takes the checkout back only when Codex releases it.
- Superseded: steps 3–6 of "Checkout handoff" above (they assumed the release would follow #314's merge). Steps 1–2 still apply when the owner approves #314; the merge is a GitHub operation and does not need the checkout.

## For Codex: black-box privacy probe (unit B acceptance)
`CLAUDE_GENESIS_ACCEPTANCE/privacy-probe.mjs` — GET-only plus one WebSocket per viewer, across the 15 response paths in `CLAUDE_GENESIS_INTEGRATION_REVIEW.md` §3b (plus the two Commander NFT paths when `--commander-id` is given). Fails on any key containing "seed", the seed value as hex/base64/base64url (`--seed-hex`, read from the disposable DB), or owner DNA fields visible to the rival.
- Self-tested 2026-12-22: **PASS** against the current game (no Genesis yet, random seed, no false alarms); **FAIL** on every planted leak in a fake server (seed key, seed value, owner DNA in a rival view).
- **Rival checks need two real players.** Local dev quick-auth always signs in the same fixed dev address, so it cannot produce a rival. Use two signed sessions on the disposable database (as unit tests do) or a second wallet session; otherwise the rival half proves nothing.
- Claude will run it against Codex's unit B build when Codex says it is ready.

## Claude independent review of Codex's units A–C (2026-12-22, read-only, committed objects only)
Reviewed `3b2fc97` (unit A) and local commits `e31f5d8` + `e9e4b7d` (units B and C; not pushed). Codex's uncommitted working files were not read.
- **Engine (A):** Claude's 17 independent tests pass against the integrated `shared/commanderGenesis.ts` (`GENESIS_ENGINE=… node --test …`). The integrated engine reproduces 16/16 of its fixtures, preserves all 16 prototype vectors (incl. Guardian) and agrees with the prototype on every vector.
- **No unapproved activation:** no modifier/evolution function is used outside the engine and its tests; the client imports only types from the engine (no Node crypto in the bundle).
- **Persistence (B), real Postgres:** `CLAUDE_GENESIS_ACCEPTANCE/genesis-postgres.verify.mjs` applied migration 0019 from `e9e4b7d` to a disposable database on the local stack (dropped afterwards): **17/17 PASS** — 20 concurrent creates → one row; first doctrine kept on retry; Guardian/unknown doctrine, 16-byte and hex seeds, 9-trait DNA, bad hash and unknown player all rejected; seed stored as 32 bytes and absent from the read columns; survives reconnection; cascades on player delete. **Scope: database guarantees only.**
- **Code review (B):** session-only identity, `no-store`, owner-only reads (rival → 404), per-player row lock + primary key, seed buffers zeroed, row mapper whitelists fields and re-verifies the DNA hash, errors not logged with row data. Good.
- **Gaps (not yet verified):**
  1. Codex's storage tests use `MemStorage` only; `DbStorage.beginCommanderGenesis` (lock + `ON CONFLICT` + mapper) has no real-Postgres test. Suggest a DbStorage test on a disposable database (pattern: `script/local/verify-transfer-queue-postgres.mjs`).
  2. End-to-end privacy probe and two-player isolation through the HTTP routes need a server built from these commits; not run (would replace the owner's #314 playtest build). Run `privacy-probe.mjs` once a separate build/port is available.
  3. Ownership transfer: a profile stays bound to `player_id`. If a Commander can change owner (trade/NFT transfer), the new owner gets "Commander not found" forever. Decide: follow the Commander, or block transfer of seeded Commanders.

## Next step
Owner confirms the engine and the owner. When a PR slot is free and Claude releases the checkout, Codex opens unit A (port the engine into `artifacts/frontier-al/shared/` with failing-first tests over the 15 vectors).
