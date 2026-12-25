# 2026-12-24 — AI Civilization Engine: plan and roadmap (docs only)

## Play
Nothing new to play. This unit adds a plan; no application code, flag or setting changed.

## Changes
- New [docs/FRONTIER_AI_CIVILIZATION_PLAN.md](../../../docs/FRONTIER_AI_CIVILIZATION_PLAN.md): verified baseline, lanes and ownership, research phases A–I with exit criteria, the AI-01…AI-10 integration queue, the 22 invariants mapped to units, owner decisions, risks.
- Roadmap Phase 27 added; baton section added; registry row 1 corrected (cadence is 120 s default, not 20 s); registry future-agent row added; pointer from the Upstash AI doc.

## Evidence (read-only)
- Live census of the local game state, 2026-12-25 00:34 UTC: AI hold 2,436 of 21,000 parcels, 0 ASCEND, 0 Officers; 2,452 owned in total. Differs from the directive's historical 2,449 and an earlier local snapshot of 2,179; not reconciled.
- Code facts checked at `ef1e364`: `commandAuthority` returns true for any AI (`shared/personalCommander.ts:65`); `deployAttack` cooldown and concurrency checks are human-only (`server/storage/db.ts:1608,1625`); AI cadence 120 s (`backgroundIntervals.ts:14`).
- Not tested: nothing was run; no simulation exists yet.

## Not done
No research workspace, simulation, skill files or MCP spec were created here; those belong to the research lane. No PR is open for this branch (a third open PR needs owner approval).
