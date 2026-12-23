# Reconciliation: gameplay integrity matrix (2026-12-21) ↔ gameplay truth matrix (2026-12-22)

- `FRONTIER_GAMEPLAY_INTEGRITY_MATRIX.csv` — 20 findings (GI-01…GI-20), dated 2026-12-21, referenced by `FINAL_PROTOTYPE_REPORT.md`; author not stated in either file. **Left unchanged** (original evidence preserved).
- `FRONTIER_GAMEPLAY_TRUTH_MATRIX.csv` — 38 mechanics (M01…M38), Claude, 2026-12-22, audited on `main` `c1dae3d`.
Re-checked tonight against `main` `c1dae3d` (read-only snapshot).

| GI | Topic | Truth matrix | Reconciled verdict |
|---|---|---|---|
| GI-01 | Crystal power routed through `commanderBonus` | M16 / candidate `battlePowers` | **Agree.** Crystal ×1.2 is applied (and reduced by radar with the rest). The candidate engine shows it as its own breakdown line. Note: this CSV row is malformed (an unquoted comma shifts the columns from `confidence` onward). |
| GI-02 | Client win chance is a smooth curve, server is ±10% step | M16 | **Agree, now proven:** `candidate/results/wave1-current.txt` — e.g. "plains d3, weak: shown 40% vs server 0%" using the real client and real server code. |
| GI-03 | Commander `defenseBonus` unused | M22 | **Agree.** |
| GI-04 | Sabotage "has no effect on mining output" | M09 | **Disagree.** Sabotage halves the stored `yieldMultiplier` (`db.ts:1782`) and mining multiplies by it (`db.ts:818`), so output IS halved while active. The real defect is the opposite: the cleanup doubles back capped at ×2.0 (`util/debuffCleanup.ts:51-55`), so upgrades above ×2.0 and repeat sabotage cause **permanent** loss. Reproduced by `candidate/wave1.regression.test.mts` ("×2.4 → 2", "2× → 0.5"). GI-04's recommended fix (add a sabotage check to mining) would apply the penalty twice. |
| GI-05 | Weapon NFT delivery has no client caller | M37 (unverified) | Not re-checked tonight (financial/NFT lane; Kilo's preserved stash touches it). Keep GI-05 as is. |
| GI-06 | Rare drops use `Math.random()` | M35 | **Agree** (non-deterministic; affects testability, not balance). |
| GI-07 | `collectAll` zeroes then credits in one transaction | — | Not re-checked; no conflict. |
| GI-08…GI-15 | Maintainability, performance, typing, dead code, retries, swallowed errors | — | Outside the gameplay-truth scope; no conflict. GI-09 (db.ts/mem.ts drift) is the reason the candidate engine must be called by both stores. |
| GI-16 | Subplot attack route missing | — | **Outdated.** `POST /api/sub-parcels/:subParcelId/attack` exists (`server/routes.ts:3977`) and matches the client call (`CommanderPanel.tsx:194`). |
| GI-17 | Commander `totalKills` unused for progression | — | Agree (not in truth matrix; progression is out of Genesis 6B scope). |
| GI-18…GI-20 | Free-purchases warning, delivery status code, mining loading state | — | No conflict. |

Truth-matrix items not in the integrity matrix: Data Centre over-grant (M04), EMP over-grant (M10), siege splash selection (M12), two biome tables (M15), orbital effects display-only (M06/M07), faction archetype bonus (M25), Extraction Complex (M26), power dependency (M27), drones never complete and lock the 5-slot limit (M34), early-adopter perks (M36).

Use: the truth matrix plus this reconciliation are the working list for Wave 1; GI-05, GI-07 and GI-08…GI-15 stay tracked in the integrity matrix.
