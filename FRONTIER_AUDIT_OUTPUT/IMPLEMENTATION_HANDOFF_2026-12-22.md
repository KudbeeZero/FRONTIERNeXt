# Implementation handoff — Claude, 2026-12-22 (evening)

Everything here was built and verified **outside the shared checkout** (Codex owns it), in isolated trees and a private throw-away Postgres, all since deleted. No application source in the checkout, no PR, no merge, no real database, no chain was touched.

## 0. UPDATE 2026-12-23: the playtest stack was down and has been RESTORED (read this first)
At ~19:55 on 12/22 nothing listened on **:5000** or **:5544** (cause still unknown; neither Claude nor Codex stopped them). On 12/23 02:08 it was restored **on the #314 build with no migration**: the stopped Postgres cluster was backed up (byte-identical copy), started from its own data directory, the existing chain state was started without reset, and `dist/index.cjs` (#314, no Genesis code) serves :5000. `schema_migrations` still ends at `0018`. Verified: health OK; chain ready (ASAs 1005–1009); 25 players, 21,000 plots, 1,610 owned (15 player / 1,595 AI) — OwnerTest's 14 plots intact; wallet-free entry from a brand-new browser lands in game in ~12 s with no wallet prompt and no new player created; Commander answers (1.4 s cold on the #314 build — the 96 ms fix is not in this build). Launcher: `tools/restore-playtest-314.mts`. Evidence: `C:\Users\domin\Documents\FrontierEvidence\2026-12-23-restore\`.
**Disposable database removed:** `frontier_sprint_c64a0258` was identity-checked (name pattern from my own script, 0 connections, a 19-migration copy) and dropped; `frontier`, Codex's two Genesis databases and `postgres` remain.

## 1. Verified results (reproducible; files under `candidate/results/`)
| Area | Before | After | Evidence |
|---|---|---|---|
| Commander question, median | 1,586 ms | **96 ms** (16×) | `commander-bench-*.txt` |
| 10 simultaneous questions | 17.8 s | **1.7 s** | same |
| DB rows read per question | ~56,000 | **~0** | same (negative reading = idle-subtraction noise) |
| Answer freshness after a write | — | answer changed correctly in both builds | same |
| Wallet-free entry (stale/expired/foreign/missing token) | wallet prompt in the stale-token cases | in game, 1 sign-in, no banner, token replaced | `entry-scenarios-*.txt`, 10 scenarios in a real browser |
| Valid session / outage / persistent 500 / broken sign-in | — | untouched / token kept / token kept + Retry banner / 1 attempt then banner, no loop | same |
| Fonts | 0 loaded (blocked by CSP) | 0 external requests, 0 CSP errors, 20 woff2 → 200, all 4 families load | `fonts-after.txt` |
| AI range scan (800-plot faction) | 680 ms | **73 ms** (3,000 plots: 2,246 → 362 ms), identical results | `ai-scan-bench.txt` |
| Migration `0019` ×2 | — | applies in either order, no conflict | coordination doc |
Tests: devSessionRecovery 17/17; Commander world-source 3/3 (2 fail without the change); AI 6/6 (grid = exhaustive on 790 queries incl. poles/date line); typecheck clean; 113 related server tests pass; earlier: Wave 1 9/9 fail today → 19/19, drones 4 of 5 fail today → 5/5, Genesis 17/17 + Postgres 17/17.

## 2. Corrections to things I said earlier
1. **Branch `8b51e5a` alone did NOT make questions faster** (measured: 2.78 s vs 2.97 s, rows/ask unchanged). It fixed cache invalidation only. The real fix is the new commit `2fdbc02` on `perf/commander-scoped-context` (patch 05).
2. **The wallet prompt is not caused by a stale token alone.** With realistic dev-session markers in storage, today's build already recovered a stale token; without them (or without a remembered faction) it showed the wallet. The fix covers all variants, so the exact trigger in your browser doesn't matter.
3. Per-mine yield is clamped by plot storage (~800) — earlier "unbounded" was wrong (already corrected in the balance doc).
4. My first "fix" for the mobile double panel and my first stale-token patch were wrong/incomplete and were withdrawn/replaced.

## 3. Ready-to-integrate, in this order (one small PR each; slots: #302 and #314 are open, Genesis has the next)
| # | PR | Artifact | Verify |
|---|---|---|---|
| 1 | **Commander performance** | branch `perf/commander-scoped-context` @ `2fdbc02` (on top of `8b51e5a`; also `candidate/patches/05`) | `session.world.spec.ts`; re-run `scratchpad/perf-bench.cjs` against a private DB |
| 2 | **Wallet-free entry recovery** | `candidate/patches/06-wallet-free-entry-recovery.diff` (+ `candidate/client/*` sources) | `devSessionRecovery.spec.ts`; browser scenarios |
| 3 | **Self-hosted fonts** | `candidate/patches/04-self-hosted-fonts.diff` | needs `pnpm add` of 4 packages (lockfile); CSP unchanged |
| 4 | **Escape closes the terminal** | `candidate/patches/01-escape-closes-terminal.diff` | open terminal, Escape |
| 5 | **Gameplay Wave 1** (sabotage/EMP timers, Data Centre, battle forecast, siege, drones) | `candidate/modifiers.ts`, `drones.ts`, tests in `candidate/*.mts` | move the suites into the app; `db.ts` and `mem.ts` both call the shared module |
| 6 | **AI corrections** | `candidate/aiExpansion.ts`, `aiSpatial.ts`, tests | see §4; integrate into `server/storage/ai-engine.ts` |
Patches 01/04/06 apply cleanly to `main` (`git apply --check --ignore-whitespace`). 04 and 06 do not overlap. Patch application needs the checkout, so they wait for Codex's release (or the owner's go-ahead).

## 4. AI civilization — findings (real engine, private fresh world, 9 minutes) and plan  *(superseded by `AI_CIVILIZATION_CANDIDATE_2026-12-23.md` and §7 below)*
- **Measured (real, unmodified engine, AI turn every 30 s):** NEXUS-7 and SPECTRE grew 1 → 8 plots each; **KRONOS and VANGUARD stayed at 1**; 0 battles. KRONOS spent all its iron on fortifying its single plot (150 → 0), so it can never afford an attack (30 iron); VANGUARD took no action at all (nothing in range, cannot expand). (`results/ai-real-engine-run.txt`.)
- Causes (consistent with Kilo's `AI_CIVILIZATION_ENGINE_AUDIT.md`): expansion is only called for `expansionist`/`economic`; zero-plot factions have no path back (the owner's world had KRONOS at 0); every AI failure is an empty `catch`; the range scan is O(owned × 21,000).
- Whether resources block attacks: yes for KRONOS (fortify drains iron); the standard AI attack (1–2 troops + 30 iron + 20 fuel) only beats defence level 1–2 (1 troop) or up to 3 on plains (2 troops) (`results/ai-review.txt`), so even funded AIs cannot take defended plots.
- **Candidate fixes (tested):** all four behaviours expand (behaviour changes *where*: economic → richest, defensive → compact, raider → toward the frontier); a faction at zero plots claims a **never-owned** land plot (deterministic per faction; never confiscates; reports when none exists); outcomes logged with throttling; spatial grid replaces the scan. Expansion model on the real seeded homes: first AI-vs-AI contact at turn **25** with the proposed rule vs turn **500** today (two factions only; corrected 2026-12-23 — the earlier 200 used the wrong home plots).
- **Not done / for the integration PR:** wiring into `ai-engine.ts` (db and mem stores), a reserve rule so fortifying never drops below one attack's cost, and an AI-Commander design (same Genesis engine and same costs/cooldowns, no hidden bonuses). Kilo's lab's weighted action tables (e.g. "35% expand") are lab values; the live engine uses a fixed priority order and a 40% turn gate — worth aligning before it models the live game.
- Scale: one faction's scan blocks the server ~1 s per turn at 800 plots; at 21,000 plots the original would take minutes. The grid is built once per turn (~10 ms).

## 5. Outstanding owner decisions
1. ~~Restart the playtest stack~~ — done on the #314 build (§0). Moving the playtest DB to Genesis later is a separate, backed-up step (`0020` applies to `frontier`).
2. ~~Renumber `0019`~~ — done by Codex (`0aaece9`: #302 keeps `0019`, Genesis is `0020`).
3. Legacy plots damaged by the old sabotage/EMP restore: restore or leave (`deriveFactsFromLegacy` flags `needsReview` rather than guess).
4. Defence cap with structures (>10 allowed today); Genesis profile on Commander transfer; early-adopter perks eligibility.
5. AI respawn rule: claim a never-owned plot (proposed) vs a fixed home plot.

## 6. Housekeeping done
Stopped and deleted: my candidate/baseline servers, chain stub, private Postgres cluster, build trees (`iso`, `base`), downloaded font packages, scratch screenshots and logs. Verified the checkout's `node_modules` intact after removing the scratch junctions. Free disk 1.62 → 6.28 GB (about 410 MB of that is my cleanup; the rest was freed by something else); free RAM 1.8 → 3.6 GB. Kept: `main` snapshot (8 MB, for the Wave 1 tests), Kilo's preserved backup, monitor tooling, small logs (6.5 MB), evidence folders.

## 7. UPDATE 2026-12-23 — restore, AI civilization, restoration dry run, phone panel (Claude)
| Area | Result | Evidence |
|---|---|---|
| **Playtest game restored** (#314 build, :5000) | Up; no migration (`schema_migrations` ends at `0018`); 25 players, 21,000 plots, 15 player-owned (OwnerTest 14 intact); chain ready (ASAs 1005–1009); wallet-free entry from a brand-new browser lands in game in ~12 s, no new player; Commander answers | §0; `FrontierEvidence/2026-12-23-restore/` |
| **AI civilization** (patches 07a, 07b) | Real engine on identical copies of the imbalanced world: KRONOS 1→1 today vs **1→3**; VANGUARD 0→0 today vs **recovers then 0→13**; fresh world: all four grow (**KRONOS 6, NEXUS-7 11, SPECTRE 9, VANGUARD 10** in 13 min; today KRONOS and VANGUARD stay at 1); 12 resolved AI-vs-AI battles (staged contact, see the report); recovery written to world history; failures logged | `AI_CIVILIZATION_CANDIDATE_2026-12-23.md`, `candidate/results/ai-real-engine-*.txt` |
| AI spatial index (07a) | Behaviour-preserving: **319 identical actions** old vs new engine; grid == brute force | `candidate/results/ai-spatial-equivalence.txt` |
| **Sabotage/EMP restoration dry run** | **0 damaged plots** in the playtest world (0 special attacks ever, 0 timers, 0 multipliers < 1); tool validated 8/8 on seeded damage; nothing written anywhere | `GAMEPLAY_RESTORATION_DRYRUN_2026-12-23.md` |
| **Phone shows two cards for one plot** (patch 02) | Reproduced and fixed: 2 cards → 1 (real browser, 390×844) | `candidate/patches/README.md`; `FrontierEvidence/2026-12-23-ai-civilization/mobile-*.png` |
| Integration queue | 01, 02, 04, 06, 07a, 07b apply **together** to pristine `main` (throwaway index), none overlaps another; `GameLayout.tsx` (02) also changed on Codex's branch (one-line merge) | `candidate/patches/README.md` |
| Genesis preview (:5100) | Does not mount in a browser: Vite **dev server** startup error in `readable-stream@2` (`process.version`), not Genesis code; suggested serving the built client | `CLAUDE_CODEX_GENESIS_COORDINATION.md` |

### Corrections (this session)
1. First AI-vs-AI contact in the expansion model is turn **25 vs 500** today, not 200 (the earlier figure used the wrong home plots).
2. The AI design changed three times because the real engine exposed flaws unit tests missed (v1 starved a rich SPECTRE of expansion; v2's alternation was reset by attacks); each has a regression test; final results above are from v3.
3. Range-scan speedup is **5–9×** (not "6–9×").
4. My "renumber the second `0019`" advice is superseded: Codex already did it (`0020`).
5. The first phone-panel patch (a deletion) stays withdrawn; patch 02 replaces it.
6. **A won battle never changes plot ownership** in either store (pillage, defence halved, influence reduced). NEXUS-7 has beaten OwnerTest's plot #1211 repeatedly without capturing it. Open question below.

### What I touched outside my scratch folder and this audit folder (full disclosure)
- Started the stopped Postgres cluster, the WSL chain and `dist/index.cjs` for the restore, and wrote `.local/stack.pid`, `.local/ready` and `.local/restore-server.log` (git-ignored runtime state, as `pnpm local` does).
- At 02:21 a typecheck through a `node_modules` junction wrote a git-ignored tsc cache (`node_modules/typescript/tsbuildinfo`) into the **shared checkout**; I deleted it a minute later and ran every later typecheck with `--incremental false`. vitest/vite caches under `node_modules/.vite` also pass through such junctions (git-ignored, harmless).
- Dropped one database: `frontier_sprint_c64a0258` (identity-checked first). Codex's two Genesis databases, `frontier` and `postgres` are untouched.
- No application source, index, branch, PR or stash was modified, and I made no direct write to any real record. Running the game again lets its own AI, mining and sign-in sessions write to the database exactly as before the outage; my verification used the existing dev player (25 players before and after, none created) and two Commander questions.

### Cleanup state
Removed: every isolated server, the private Postgres and all lab databases, scratch trees and junctions. **Kept:** a byte-identical backup of the owner's stopped Postgres cluster (126 MB) in the scratchpad (`pg-backup-pre-restore`, safe to delete once you are happy with the restored game), the restore launcher (`tools/restore-playtest-314.mts`), evidence folders. Free disk 27 GB, free RAM 3.9 GB.

### Decisions for the owner
1. **Is land capture by battle intended?** Today a won battle only pillages and weakens (finding 6); AI war has no territorial consequence.
2. Pause the AI in your playtest? The original engine is attacking OwnerTest's plot #1211 about every 12 minutes (4 wins since the restore).
3. AI tunables (`POLICY` in `ai-civilization.ts`): recovery cooldown 30 min / 3 per 24 h / shield 30 min / site = richness ≥ 50 and ≥ 8 free neighbours / expansion cost 10 iron + 5 fuel / 25 % land cap / growers build once per 4 expansions. NEXUS-7 and SPECTRE expand somewhat less than today (+11 / +7 vs +15 / +16 in 24 min): your call on the trade.
4. Human attackers are not limited by the last-plot rule (only AI attackers).
5. Still open from before: structure defence above 10 (plot #2308), Genesis profile on Commander transfer, early-adopter perks.
6. Genesis: serve a built client on :5100 so the UI can be render-checked (see coordination).
