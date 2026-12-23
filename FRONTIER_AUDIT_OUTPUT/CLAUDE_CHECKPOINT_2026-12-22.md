# Claude development checkpoint — 2026-12-22 (context reset)

## Preserved (do not reset)
- Game: http://localhost:5000 running #314's build (head `c4e9473`), for the owner's personal playtest.
- Checkout: `C:\Users\domin\Downloads\testLM\FRONTIERNeXt` on `feat/globe-return-viewpoint`, clean. No worktrees.
- Open PRs (2/2): #302 (financial, owner-held), #314 (held for owner playtest; CI green; review clean of important findings). Next free slot reserved for Commander Genesis (Codex).
- Assignments: Codex = sole Genesis implementation owner. Claude = independent review, gameplay integration validation, browser verification. Kilo's work and stashes untouched (stash `kilo-routes-preserve-7-20261221` preserved).

## Done (closed out)
- #312 merged (`405622f`), #313 merged (`c3d12f8`).
- #314 built, reviewed, browser-verified; QA passed (desktop/tablet/mobile, reduced motion, rapid input, reload).
- Genesis: 17 independent tests (`CLAUDE_GENESIS_ACCEPTANCE/`), integration review and coordination docs.
- Overnight report: `OVERNIGHT_ENGINEERING_REPORT.md` (economy display defects I-2..I-9, performance baseline, UX review, freshness inventory).

## Active priorities (after reset)
- A. Commander performance: every Commander question loads all 21,000 plots (`storage.getGameState()` in `server/territory/routes.ts` ask route). Measure first; then scoped projection preserving authorization, privacy and answer accuracy.
- B. Fonts: Google Fonts blocked by CSP (`client/index.html:108-110`, `client/src/components/game/hud/hud.css:8`, CSP in `server/securityHeaders.ts`). Prefer self-hosted, licensed fonts; do not weaken the CSP.
- C. Keep #314 playable and verified for the owner.
- D. Genesis: Codex-owned; checkout handoff prepared for after #314 approval and merge.

## Update
- A: implemented on `perf/commander-shared-world` (ask uses the shared feed state; chat no longer marks the world stale); typecheck clean, 79 related tests pass; not yet browser-verified (needs a build, which would replace the playtest build).
- B: fonts not started (needs the checkout). Candidates: @fontsource Orbitron, Chakra Petch, Inter, JetBrains Mono, all OFL-1.1.

## Rules
No new worktrees · max two open PRs · CI is a merge gate only · one monitor per operation · no unauthorized merges · no financial/blockchain changes · no unnecessary infrastructure.

## Sprint checkpoint 1 (gameplay engineering sprint)
- Genesis 3b2fc97: 17/17 independent tests pass against the integrated module; 16/16 fixtures (incl. Guardian) reproduced and match the prototype; engine not wired to any route (no read-time generation, no modifiers). Persistence/privacy: waits for unit B.
- candidate/modifiers.ts + candidate/wave1.regression.test.mts: current code 2 parity pass / 9 defects fail; candidate 19/19 (results/ folder).
