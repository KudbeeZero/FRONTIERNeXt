---
name: code-review
description: "FRONTIER independent code review methodology: read-only source inspection, zero code changes, exact file:line references, P1/P2/P3 severity classification, combat bug detection (crystal ignored, defenseBonus unused, sabotage debuff ineffective, client/server win-chance mismatch, morale penalty inconsistency), economy consistency verification, Commander integration assessment, visual quality scoring, maintainability risk identification (4592-line routes.ts, 3720-line db.ts), dead code detection. Use for code audit, bug triage, and review-quality questions."
---

# Code Review Skill

## Review Methodology

1. **Read-only inspection** — Zero code changes, zero commits, zero deploys
2. **Exact file:line references** — Every finding points to specific location
3. **Severity classification** — P1 (correctness), P2 (consistency), P3 (maintainability)
4. **Test-backed verification** — All claims backed by existing test counts or source inspection
5. **No speculation** — Mark unverified findings as "unverified"

## P1 Bugs Found (Combat)

| Bug | File | Lines | Impact |
|-----|------|-------|--------|
| Crystal ignored in battle | `server/engine/battle/resolve.ts` | 31-35 | Attack power doesn't include crystal × 1.2 |
| Commander defenseBonus unused | `server/engine/battle/resolve.ts` | 55-77 | Defending commander's defense bonus never applied |
| Sabotage debuff ineffective | `server/storage/db.ts` | 791-899 | `sabotageDebuffUntil` stored, never read by mineResources |
| Client/server win-chance mismatch | `client/lib/battlePlanner.ts` | 238-241 | Client smooth curve vs server ±10% randFactor |

## P2 Issues

| Issue | File | Lines | Impact |
|-------|------|-------|--------|
| Morale penalty inconsistency | `tuning.ts` vs `schema.ts` | 28 vs 774 | 0.15 vs 0.25 — two different values |
| Subplot attack route missing | `routes.ts` | — | Schema defined, no matching route |

## P3 Maintainability

| Issue | File | Lines |
|-------|------|-------|
| Monolithic routes.ts | `server/routes.ts` | ~4592 lines |
| Monolithic db.ts | `server/storage/db.ts` | ~3720 lines |
| Dead code: forwardLiquiditySplit | Imported, never called | — |
| Silent catch blocks | Various | — |

## Commander Integration Assessment

**Partially integrated** (5/10 score):
- ✅ Attack launch gate (required to attack)
- ✅ Attack power (attackBonus)
- ✅ Concurrent attack limit (maxConcurrentAttacks by tier)
- ✅ Special attack eligibility (requiredTier)
- ✅ 12h lock after attack deployment
- ❌ Battle defense (defenseBonus unused)
- ❌ Resource production/mining yield
- ❌ Construction cost/speed
- ❌ Weapon NFT delivery (no commander-weapon linkage)
- ❌ Progression (totalKills tracked but unused)

## Scorecard Categories

| Category | Score | Key Evidence |
|----------|-------|--------------|
| Architecture | 7 | Clean client/server/chain/shared separation |
| Code Quality | 6 | tsc clean, tests pass, but `any` usage, silent catches |
| Gameplay Completeness | 7 | Core loop complete; P1 combat gaps |
| Visual Quality | 4 | No LOD, no cinematic battle rendering, separate meshes per plot |
| Economy Consistency | 8 | Deterministic ASCEND, replay-protected ALGO |
| Combat Depth | 6 | Deterministic resolver; crystal/defense bonus unused |
| Commander Integration | 5 | Combat gate only; defense/economy/progression unused |
| Performance | 5 | World cache added; no paging, no instanced meshes |

## Files

- `FRONTIER_AUDIT_OUTPUT/FRONTIER_INDEPENDENT_CODE_REVIEW.md` — Full code review
- `FRONTIER_AUDIT_OUTPUT/FRONTIER_OWNER_FINAL_REPORT.md` — Owner final report with scorecard
- `FRONTIER_AUDIT_OUTPUT/CORRECTED_COMBAT_FINDINGS_FOR_KILO.md` — Corrected combat findings
- `FRONTIER_AUDIT_OUTPUT/FRONTIER_MASTER_ARCHITECTURE_API_AUDIT.md` — Architecture API audit