# FRONTIER freshness register

**Checked:** 2026-12-22 00:36 America/Chicago (2026-12-22 06:36 UTC)  
**Scope:** read-only repository and PR snapshot plus isolated Commander Genesis prep. This register is a point-in-time record; it is not a background monitor.

## Current source and integration capacity

| Item | Status | Evidence and next freshness check |
|---|---|---|
| `main` | CURRENT | Rechecked through read-only GitHub MCP at 2026-12-22 06:36 UTC and unchanged since 06:26: live GitHub `main` is `c1dae3d1fd9f9c4508ff4e779f21871c1d50a218`, an automated session-log commit whose parent is PR #313 merge commit `c3d12f864706b0f12b604dd5f6971ed9d193bebf`. Do not refresh shared refs while Claude owns the checkout. |
| PR #312 / commander navigation | MERGED | Closed and merged at `2026-12-22T05:06:05Z`; merge commit `405622f80557d5886795e5e6800c9fb809d7fb59`. Exact head `504815ab89948e4d470372bed109b380129dfef1` has CI run #909 success. The merge occurred outside this task; Codex did not merge. Claude's explicit checkout release is still unconfirmed, so application editing remains blocked. |
| PR #302 / plot mint correctness | STALE | Open at head `06483dd4aaca824f7cae29772005f07261450821`, based on `96b08555e11503c3817e572de19697c145161568`, behind current `main` `c1dae3d`. Recheck CI/reviews before any integration; it is financial and remains owner-gated. |
| PR #313 / workflow guard | MERGED | Merged at `2026-12-22T06:25:52Z` as `c3d12f864706b0f12b604dd5f6971ed9d193bebf`. |
| PR #314 / Commander targeting | OPEN | Rechecked at 06:36 UTC; open on `feat/globe-return-viewpoint` at head `a0f042b8a8ba4aabd130fabf601dce575c446f82`, based on current `main` `c1dae3d`, last updated 06:31 UTC. It is Claude's active checkout. |
| PR capacity | FULL | Read-only GitHub MCP shows #302 and #314 open. The owner limit is two open PRs including drafts, so there is no PR slot. |
| PR reviews | NOT RECHECKED | PR metadata and exact heads were read; review threads were not fetched during this unit. |
| Local tracked worktree | OCCUPIED | Last successful check at 06:30 UTC reported `feat/globe-return-viewpoint` at `a0f042b8a8ba4aabd130fabf601dce575c446f82`, tracking `origin/feat/globe-return-viewpoint`. A Claude process was present and `git diff --name-only` showed an uncommitted `artifacts/frontier-al/client/src/components/mission-control/generated.ts`; a status snapshot moments earlier also showed globe/territory edits. A read-only `git rev-parse HEAD` attempt at 06:36 UTC stalled and was interrupted; no Git mutation or lock-file action occurred. Checkout release remains unconfirmed. Codex writes for this unit are confined to `FRONTIER_AUDIT_OUTPUT/CODEX_GENESIS/`. |
| Agent assignment | BLOCKED | `/root/algo_auditor_review` is completed and read-only. Claude still owns the active checkout; no explicit release was observed. |

## Commander Genesis prep

| Item | Status | Evidence |
|---|---|---|
| Corrected DNA v1 contract | READY FOR INTEGRATION | `DNA_V1_SPEC.md`: ten integer traits, each 10–90, total exactly 500; five zero-sum archetypes; Guardian alias to Sentinel; deterministic server-seeded generation; bounded evolution. All gameplay effects remain inactive. |
| Python reference math | CURRENT | `genesis_math.py`, `test_genesis_math.py`, and fixtures are the independent reference. `python -m unittest -v test_genesis_math.py`: 12/12 passed in 0.389s. |
| TypeScript parity port | READY FOR INTEGRATION | `genesis_math.ts` is isolated in this directory. On Node 24.19.0, `node --experimental-strip-types FRONTIER_AUDIT_OUTPUT/CODEX_GENESIS/verify_typescript_vectors.mjs` passed 16 acceptance vectors (including the Guardian alias) and all 5,000 deterministic simulation profiles against Python-produced hashes. It does not import or change application code. |
| Visual prototype V1 | VERIFIED | `verify_prototype_browser.mjs` passed in Edge; five archetypes, Guardian alias, 10/50/90 curve and progression 0/3/5; responsive at 768×1024 and 390×844. See `V2_BROWSER_VERIFICATION.md` and `screenshots/`. |
| Visual prototype V2 | VERIFIED STATIC PREP | Five portrait PNG sources remain preserved; 384w/768w/1080w WebP derivatives are used by V2. Readability and cold-load responsive candidates pass at 1440×1000, 768×1024, 390×844, and 360×800 in Edge. Zero external requests/page errors. Latest screenshots and the refreshed 9.8-second, 78-frame MP4 are in `screenshots-v2/`. This is not an in-game integration. |
| Portrait asset preparation | READY | 15 local WebP variants total 1,097,054 bytes. Five selected 1080w variants total 658,768 bytes versus 11,872,043 bytes for five full PNGs. See `assets/responsive/portrait-manifest.json`. Original PNGs remain unchanged. |
| Migration and acceptance prep | READY FOR REVIEW | `MIGRATION_PREP.md` maps V2 sections to current React architecture and records identity/type boundaries. `ACCEPTANCE_TEST_PLAN.md` defines six application acceptance test groups. None has run against the app. |
| DNA math regressions | VERIFIED | `python -m unittest -v test_genesis_math.py`: 13/13 pass. TypeScript parity: 16 acceptance vectors and 5,000 deterministic simulated profiles pass. |
| Existing Commander compatibility | READY FOR INTEGRATION | `COMPATIBILITY_ASSESSMENT.md` preserves current tier identity separately and specifies an unseeded legacy state without inferred DNA. A database/API compatibility test is still required in the application checkout. |
| Gameplay activation | BLOCKED | No DNA profile is persisted or displayed in the game. The proposal does not change combat, building, economy, mining, ASCEND, or other gameplay rules. A separate reviewed design and failing-first tests are needed before any modifier can be activated. |

## MCP and local runtime

| Item | Status | Evidence |
|---|---|---|
| Codex Frontier MCP config | REGISTERED | Existing stdio entry and seven-tool allowlist remain configured without storing a token value. See `MCP_SETUP_AND_VERIFICATION.md`. |
| Frontier MCP live handshake/tools | VERIFIED, TOOLS NOT CALLED | Installed Python MCP SDK 2.3.0 and Python 3.14.11 completed stdio `initialize` + `tools/list` against the registered script using a minimal token-free environment. Protocol `2025-11-25`; seven tools listed. Unprivileged child startup was sandbox-blocked; user-authorized elevated verification passed. Independent of game availability. |
| Frontier session token | NOT PASSED | `FRONTIER_SESSION_TOKEN` was absent from the token-free probe environment; no value was read, copied, printed, or supplied. This does not establish whether a token exists in another process or store. |
| Local game / in-app performance | UNTESTED | No game API, LocalNet, database, player record, or actual game performance check was used in this prep. |
| GitHub MCP | CURRENT | Read-only calls fetched current main, open PR search results, and metadata for #302, #313, and #314. PR review threads and Actions state were not rechecked in this refresh. No GitHub write operation was used. |

## Known stale or superseded pointers

- Root `AGENTS.md` supplied for this session names `feat/living-territory` and older PR #298 work. The live checkout is `feat/globe-return-viewpoint` and Claude has tracked edits there. Treat live Git/PR state as current; do not switch branches or rewrite shared handoff files while ownership is unclear.
- Earlier Commander DNA examples (Guardian total 540, Reaper/Conqueror total 460, and the linear modifier) are superseded by `DNA_V1_SPEC.md` and its executable fixtures.
- A previous session handoff lists duplicate-ASA work as a next task. The current owner assignment is Commander Genesis preparation; no unrelated application task was started.
- Local `origin/main` was not refreshed or compared during this check. Live GitHub `main` advanced to `c1dae3d` after PR #313 merged; refresh refs only after checkout release and when shared Git operations are clear.
- Migration 0017/0018 and queue work are outside this unit. No migration or database was touched.

## Next recommendations

1. **Confirm Claude has released the application checkout and wait for PR capacity.** #302 and #314 fill the two-PR limit. Dependencies: explicit release, a free PR slot, and refreshed refs.
2. **Resolve Codex CLI MCP home discovery.** Direct Python MCP SDK handshake and seven-tool listing now pass without a token; the earlier CLI still could not find `CODEX_HOME`. Keep any session token in the existing secret store.
3. **Integrate the server-only TypeScript math with parity tests, then add persistence and the playable UI as separate reviewed steps.** Keep modifiers inactive. Dependencies: released checkout, an available PR slot, agreed persistence contract, and passing focused/full CI.

## Refresh triggers

Refresh this register before resuming integration, after every PR-head or base change, after a CI completion, after a review/assignment change, and whenever MCP or local-game availability changes. Do not infer freshness from a green run on an older SHA. PR #313 merged and PR #314 opened during this unit; both events are recorded above.
