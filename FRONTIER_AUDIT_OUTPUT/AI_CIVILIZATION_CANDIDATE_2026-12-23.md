# AI civilization — candidate implementation and real-engine evidence (Claude, 2026-12-23)

Implements the owner's approved direction. **Nothing here is applied to the checkout, a PR, or the live game.** Two patches against `main` (`c1dae3d`), tested in isolated trees and on isolated copies of the world.

## 1. Owner direction → what was built
| Direction | Implementation | Where |
|---|---|---|
| All four factions can expand, construct, produce and fight | Every personality has all four steps (`attack`, `expand`, `build`, plus `recover` at zero territory); only the order and the targets differ. Today only NEXUS-7 and SPECTRE ever expand, and only KRONOS ever builds. Production (`mine` + `collect`) already ran for all four. | `ai-civilization.ts` `TURN_PLAN`, `turnPlan` |
| Zero-territory faction recovers on suitable never-owned land near its homeland | Nearest never-owned plot to the faction's **seeded homeland** (`HOMELAND_PLOT_ID`: 5250, 10500, 15750, 20000) that has **richness ≥ 50** and **≥ 8 free neighbouring plots** within 0.08 rad, searched outward 0.05 → 0.8 rad; if none is suitable, the nearest free plot is used and flagged `marginal`; if no free land exists it reports and does nothing | `planRecovery` |
| Never confiscate player land, never overwrite another faction | Candidates are filtered to unowned, for-sale land; the purchase itself is the server's own conditional claim (`ownerId IS NULL`), which cannot overwrite. Test: nothing owned is ever taken across 600 simulated turns on a copy of the real world | `isNeverOwned`, `purchaseLand` |
| No unlimited free expansion | Expansion now **costs 10 iron + 5 fuel** (the AI paid nothing before), is limited to one plot per faction per turn, and a faction may hold at most **25 %** of all plots | `POLICY.expansionCost`, `maxLandShare` |
| Documented recovery cooldown | **30 min** between recoveries, **at most 3 per 24 h** | `POLICY.recovery` |
| Recovery in world history | One `ai_action` event per recovery, text starting `[RECOVERY]` (also how the cooldown survives a server restart) | `recoveryEventText`, `loadRecoveries` |
| No immediate repeated elimination | An AI cannot attack another AI's **last plot**, nor any plot of a faction inside its **30-min recovery shield**. Player land is not affected by this rule | `aiMayAttack` |
| Preserve distinct personalities | Different attack targets (unchanged), **expansion targets** (NEXUS-7 random, SPECTRE richest land, KRONOS compact, VANGUARD toward the front), **build preferences** (KRONOS defence → bunker, SPECTRE yield → mine, NEXUS-7 and VANGUARD yield), and rhythm: KRONOS and SPECTRE alternate build and expand; NEXUS-7 and VANGUARD expand four times per build. **Attack is every personality's first option.** | `TURN_PLAN`, `BUILD_PREFERENCE`, `turnPlan` |
| Spatial optimization | Grid index replaces O(owned × 21,000) scans: identical decisions, 5–9× faster | patch 07a |

Also fixed on the way: every AI failure used to be an empty `catch` (no trace); failures are now one throttled log line each plus counts, and one faction's error can no longer abort the turn for the others. Fortifying now keeps one attack (30 iron / 20 fuel) in reserve: the measured KRONOS failure was fortifying itself from 150 iron to 0 and never being able to strike.

## 2. Real-engine evidence (isolated, never the live game)
The **unmodified-vs-patched real server** (`runAITurn` against Postgres, AI turn every 30 s) on identical copies of the current imbalanced world. Fixture, stated plainly: the two big empires are 17° apart (0.298 rad; attack range is 0.11 rad), so **no AI-versus-AI battle is possible in the real imbalanced world today**; both runs therefore stage the same border skirmish (6 SPECTRE plots just outside NEXUS-7's border) and release VANGUARD's lone plot so it starts with zero territory. The engines' decisions then run unmodified.

| 24–26 min, 30 s turns (starting counts differ slightly: the two copies were taken at different moments from the live, growing world) | Today's engine (baseline) | Patched (final v3) |
|---|---|---|
| KRONOS | 1 → **1** | 1 → **3** (2 expansions, 2 fortifications; fortress-first is its personality) |
| VANGUARD (started at 0) | **0** (never recovers) | 0 → **13** (recovered once at 03:12:52, then expanded) |
| NEXUS-7 | 786 → 801 (+15) | 790 → 801 (+11; 8 expansions, 1 build) |
| SPECTRE | 821 → 837 (+16) | 830 → 837 (+7; 6 expansions, 6 builds) |
| Recovery events in history | 0 | **1** (`[RECOVERY] VANGUARD re-established itself on never-owned plot #15894 (1.3° from its homeland, richness 99, 38 open neighbours)`) |
| Resolved AI-vs-AI battles | 12 | 12 |
| Failures visible in the log | none (swallowed) | counted, throttled |

Fresh world (nothing staged; homes 63–115° apart so no contact is expected): **KRONOS 1 → 6, NEXUS-7 1 → 11, SPECTRE 1 → 9, VANGUARD 1 → 10 in 13 minutes** (three expansions were refused by the new cost: `SPECTRE|expand|cannot afford the expansion cost ×3`, which is the 'no free expansion' rule working) (today: NEXUS-7 and SPECTRE grew 1 → 8 in 9 minutes while KRONOS and VANGUARD stayed at 1, `candidate/results/ai-real-engine-run.txt`).

AI-versus-AI battles in the real UI (War Room, patched server on the isolated copy): `FrontierEvidence/2026-12-23-ai-civilization/patched-ai-factions.png`.

**The design changed three times because the real engine showed flaws that unit tests did not** (all logged in `candidate/results/`):
1. v1 built before expanding: SPECTRE (8,000 iron) always had an affordable upgrade, **9 builds, 0 expansions, stuck at 816 plots for 26 min**.
2. v2 alternated only when the *previous* action was a build: SPECTRE's attacks landed in between, **5 builds, 7 attacks, 0 expansions**.
3. v3 counts builds and expansions independently of attacks (and growers invest once per four expansions, because NEXUS-7 sat on 11,000 unspent iron and never built). Each fix has a regression test that fails without it.

## 3. Tests
- `aiCivilization.test.mts`: **7/7** on a copy of the current imbalanced world and on a synthetic world (recovery site is the nearest *suitable* one, checked exhaustively; gating reasons; marginal fallback; protection; budgets and reserve; personalities and rhythm; a 600-turn simulation with two factions driven to zero).
- `ai-engine.spec.ts`: the original 17 + **11 new that all fail on today's engine**; the four AI spec files total **38/38**.
- `ai-spatial.spec.ts` 3/3 (grid == brute force incl. poles/date line/order/duplicates); **old vs spatial engine: 319 identical actions** over 12 random worlds × 25 turns.
- Full server suite on the patched tree: 1,005 pass; 2 fail because image assets are missing from the scratch tree (the same 2 on unpatched `main`); one load-dependent flake in `dbHalt.db.spec.ts` (passes 6/6 alone on both trees).
- Patches 07a then 07b reproduce the verified tree **byte for byte** on pristine `main` blobs.

## 4. Open findings and decisions for the owner
1. **A won battle never changes ownership** in `db.ts` or `mem.ts` (`resolveBattle`): it pillages resources, halves the plot's defence, lowers influence and applies the loser's morale debuff. Evidence: NEXUS-7 beat OwnerTest's plot #1211 ten times in a row (41 vs 21) and the plot is still OwnerTest's. I did not find a capture path (the territory service handles a captured base's aftermath but I did not locate who transfers it). **So AI "war" currently produces pillage, not conquest.** Is capture intended? If yes it is a separate gameplay unit; this work does not change it.
2. **The live playtest AI is attacking OwnerTest's plot #1211 about every 12 minutes** (4 resolved wins in the 3 hours since the restore, each pillaging and halving its defence). That is the original engine behaving as designed; say if you want the AI paused for your playtest.
3. Tunables are my proposals, all in `POLICY` (`ai-civilization.ts`): cooldown 30 min, 3 per 24 h, shield 30 min, richness ≥ 50, ≥ 8 free neighbours, expansion cost 10/5, 25 % land cap, build cadence. Human attackers are **not** limited by the last-plot rule (only AI attackers).
4. Not done: the in-memory store (`mem.ts` has its own `runAITurn`), AI Commanders (should use the Genesis engine and the same costs, no hidden bonuses), and wiring into the live game (needs the checkout and a free PR slot).

5. **Cost of the new rules, stated plainly:** NEXUS-7 and SPECTRE expanded **less** than under today's engine in this window (+11 / +7 versus +15 / +16) because expansion now costs resources and they invest in construction. That is the trade for KRONOS and VANGUARD playing at all, but it is a tuning decision (`POLICY.expansionCost`, `GROWER_BUILD_EVERY`) that is yours.
