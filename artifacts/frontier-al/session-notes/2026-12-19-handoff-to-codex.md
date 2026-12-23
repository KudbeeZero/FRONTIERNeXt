# Handoff to Codex — branch feat/living-territory

Written 2026-12-19; **updated 2026-12-20** after PR #298 was made ready. The rules and the open-work list live in the repo-root `AGENTS.md`; this note is the narrative and the evidence.

## State
- PR #298 → `main`: open, **ready for review**, `mergeable_state: clean`, head `0e2cdac`, pushed. Not merged. Merging it auto-deploys.
- CI on `0e2cdac`: all 7 checks passed. CodeQL: 0 open alerts. Three dev-script `js/sql-injection` alerts (#55, #58, #59) were dismissed as false positives by the owner's decision (SQL read from repo-owned files, no external input).
- No tracked changes in the working tree. Untracked, not to be committed: `docs/SUBPLOTS_AND_TERRAFORMING_AUDIT.md`, `docs/subplot-audit/` (owner reads first), `.kilo/`, `.vscode/`, `FRONTIER_MASTER_INTELLIGENCE_REPORT.md`, `*-before-after.png`, and the agent notes (`AGENTS.md`, `CODEX.md`, `session-notes/2026-12-19-*.md`).
- The earlier statement "~49 uncommitted files" is obsolete. They were committed in `59374d1` (checkpoint), then `f112516` (terrain detail and the wallet-popup header, which also swept in `docs/UPSTASH_BOX_SETUP_PLAN.md` and `docs/VISUAL_UNIT_1.md`), `ba03492` (keep a relaxed CSP in dev), `8a203f3` (Algorand payment and ASA guards plus the PR readiness review) and `0e2cdac` (deploy checklist). All are on origin.
- Game: local stack at http://localhost:5000 (`corepack pnpm run local --background`; stop with `--stop`). Data in `.local/` — never print `state.json` or `wallets.json`.

## What landed since the first version of this note
- **Mining** (was open item 1): per-plot in-flight tracking replaced the shared set in `GameLayout.tsx`; a full plot does not start a cooldown; the cooldown display applies the AI Lab reduction. Tests: `server/storage/mining.spec.ts`, `client/src/lib/mining.test.ts`. Record: `docs/MINING_QUEUE_VERIFICATION.md`.
- **ASCEND queue** (was open item 2, partly): fractional claim amounts via migration `0018`; a drain claims a row (`pending → sending`) before submitting so overlapping drains cannot double-send; recipients who have not opted in stay pending instead of failing at attempt 20. Tests: `transferQueue.spec.ts`, and `transferQueue.db.spec.ts` against a disposable Postgres. Chain calls are stubbed.
- **Security headers:** moved to `server/securityHeaders.ts`; COOP is `same-origin-allow-popups` so wallet extensions can post the signature back to the opener; CSP stays on (relaxed) in development. `securityHeaders.spec.ts` fails without the COOP option and passes with it. Not tried in a real wallet popup.
- **Chain hardening** (`8a203f3`): MainNet needs explicit `ALGOD_URL`, `INDEXER_URL` and a pinned `ASCEND_ASA_ID`; unknown network names are rejected; ASCEND ASA auto-creation is refused off LocalNet; `verifyAlgoPayment` needs algod to confirm the same round as the Indexer. Full detail and the independent review's CONCERNS verdict: `docs/audit/2026-12-20-pr-298-no-cost-readiness-review.md`.
- **Deploy checklist** now lists migration `0018` after `0017` and notes the algod recency limit.
- The client `sidePanels.ts` SSR failure is fixed with a regression test, and the full client run passed in CI.

## Verified
- Re-checked by Claude on 2026-12-20: `check` exit 0; server suite 862 pass before `8a203f3`; the four newer specs 42/42; client mining test 5/5; `globe-fibonacci-parity.spec.ts` 5/5 alone (its earlier 5-second timeouts were under load); the COOP spec fails without the fix.
- Reported by Codex, not re-run by Claude: server suite 873 pass / 49 skipped after `8a203f3`; queue DB spec 4/4; `test:db:local` 40/40.
- CI results are GitHub's, for head `0e2cdac`. They say nothing about production.

## Not verified
- Real LocalNet transfers, opt-in, reconciliation, crash recovery, the claim route's balance effect.
- A real wallet popup with the new header; TestNet; MainNet; production.
- That a configured MainNet endpoint or ASCEND ID belongs to MainNet.
- Whether algod keeps a payment long enough for a late retry (a late re-submission may get 402).
- Existing queue rows against the `0018` cast.
- Visual Unit 1 is partial: static 60 FPS held; camera smoothness and a developed-territory capture are unverified.

## Not done
1. **Owner-only, blocks the merge:** apply `0017` then `0018` to the target DB by hand; `/mainnet-gate` and `algo-auditor` passes (none installed here); independent security review; standing owner security items; merge approval.
2. NFT queue leftovers: mint jobs lost on restart and commander retry stuck on `already_minting`; legacy purchase stores no price so refunds cannot work; Retry Mint button dead for states it shows; weapon NFTs have no opt-in or delivery endpoint/UI. Funds-adjacent: MainNet rules apply, LocalNet only.
3. Confirm the collect card and stored counts agree after the mining fix.
4. UI brief not started: floating/dockable/collapsible panels, immersive mode, menu review, notification centre, design system, responsive matrix, `docs/UI_UX_MENU_AUDIT.md`, `docs/NFT_QUEUE_VERIFICATION.md`.
5. Re-capture mining/construction/mobile screenshots after the `data-chrome` change.
6. `docs/HANDOFF.md` (repo baton) is stale; rewrite it when PR #298 merges.

## Ground rules
- One PR at a time; never commit to `main`; no merge, no production deploy, no real money, no MainNet, no paid services.
- Test-first for each fix. Say "untested" when untested.
- Another agent may write in the same tree (a commit appeared mid-task on 2026-12-20): fetch and check status right before committing, add named paths only.
- `check` rewrites mission-control generated files: `git checkout -q -- client/src/components/mission-control/` afterwards.
- Run full suites one at a time. Server specs need `--config vitest.server.config.ts`.

## Next
Wait for the owner: migrations, gates and the merge decision. After that, rewrite `docs/HANDOFF.md`, then pick up item 2 (NFT queue leftovers) with a failing test first.
