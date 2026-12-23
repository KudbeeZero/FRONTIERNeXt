# Sabotage and EMP damage — restoration DRY RUN (Claude, 2026-12-23)

**Status: dry run only. No database was modified.** Every query ran inside `BEGIN READ ONLY` and was rolled back. Applying anything needs the owner's separate approval of this report (none is requested below, because none is needed today).

## 1. Result on the owner's playtest database (`frontier`, port 5544)

| Check | Result |
|---|---|
| Plots scanned | 21,000 |
| `special_attack` events (any kind) | **0** — special attacks have never been used in this world |
| Plots with a sabotage or EMP timer set | **0** |
| Plots with `yield_multiplier` below 1 (only sabotage can cause this) | **0** |
| Plots with sabotage or EMP evidence | **0** |
| **Proposed restorations** | **0** |

Nothing in the playtest world was damaged by the old sabotage/EMP code, so there is nothing to restore here. (`candidate/results/restoration-dryrun-playtest-db.json`.)

Two things looked like damage and are not:
- 58 events mention "EMP": they are **orbital "EMP storm" notices** (truth matrix M07, display only; mining ignores them). They are not special attacks and changed no plot.
- **Plot #2308** (OwnerTest) has defence 10 although its turret + shield generator + fortress grant 16. That is the **defence cap of 10**, not an EMP loss. It belongs to the open owner decision "defence above 10 from structures", not to this restoration.

The other non-default multipliers are consistent: #2308 ×1.2 (one yield upgrade) and #2329 ×1.05 (Data Centre level 1 as built).

## 2. Why zero is believable: the tool was validated on known damage
A "0 found" is only meaningful if the tool can find damage. On a **disposable copy** (never the live database) I reproduced the legacy bug outcomes for 8 plots with known right answers, then ran the same tool:

| Plot | Seeded situation | Expected | Tool |
|---|---|---|---|
| #1211 | sabotage on ×3.0 → cleanup capped at 2.0 (permanent loss) | RESTORE 2.0 → 3.0 | ✅ RESTORE 3.0 |
| #2274 | sabotaged twice, one restore (×2.0 → 0.5) | RESTORE → 2.0 | ✅ RESTORE 2.0 |
| #2342 | EMP twice, one restore (defence 4 → 2) | RESTORE → 4 | ✅ RESTORE 4 |
| #2363 | EMP at defence 1 received a free +2 | GAIN, not restored | ✅ GAIN |
| #2397 | sabotaged and fully restored | no damage | ✅ NO_DAMAGE |
| #2418 | multiplier 0.7, no ledger, no upgrades | RESTORE → 1.0 | ✅ RESTORE 1.0 |
| #2452 | sabotage still active | REVIEW (wait for expiry) | ✅ REVIEW |
| #2486 | stored value above its history | REVIEW, never "fix" upward | ✅ REVIEW |

8/8 correct, and **no false positives across the other 20,992 plots** (`results/restoration-dryrun-validation-fixture.json`).

## 3. The rule the tool applies (so the owner can check it)
A restoration is **proposed only if all three hold**:
1. the plot has sabotage/EMP evidence (a `special_attack` event naming it, or a debuff marker, or a multiplier below 1);
2. its own history proves the right value — yield: `1 + 0.2 × (“upgraded yield” events) + Data Centre as built`; defence: `base (1; 2 for an AI home) + (“upgraded defense” events) + structure grants (turret 3, shield generator 5, fortress 8) ≤ 10`;
3. the stored value is **below** that proof.

Otherwise it is REVIEW (never a guess), GAIN (reported, not removed), or NO_DAMAGE. Active effects are skipped until they expire (the cleanup restores them). Raising a value is never done from a single data point.

## 4. If a restoration is ever needed (proposed procedure — not built into the game, not run)
1. Re-run the dry run on the then-current database and hand the owner the plot list (original → proposed, with evidence).
2. Owner approves **that specific list**.
3. In one transaction per plot: copy the row's two fields to a `restoration_backup` table (plot, field, original, proposed, evidence, timestamp), then `UPDATE … SET field = proposed WHERE id = … AND field = original` (the `AND field = original` guard makes it idempotent and refuses to overwrite anything that changed since the report).
4. Verify counts, keep the backup table, and record a world-history event per plot.

## 5. Preventing new damage (already prepared, separate PR)
`candidate/modifiers.ts` + `drones.ts` (Wave 1) make sabotage and EMP **timed effects that never touch base stats**; their regression tests fail on today's code (9 of 9 defects) and pass on the candidate (19/19). Until that merges, **any new sabotage/EMP use in the playtest world can cause the permanent losses in §2**; re-run this dry run after any such use.

## 6. Reproduce
```
cd FRONTIER_AUDIT_OUTPUT
env -u DATABASE_URL -u NEON_DATABASE_URL ../artifacts/frontier-al/node_modules/.bin/tsx tools/gameplay-restoration-dryrun.mts
# other database:  DRYRUN_DB=<name> DRYRUN_PORT=<port> DRYRUN_PW_FILE=<password file>   (output file: DRYRUN_OUT=<path>)
```
Scope limit: only the local playtest database was scanned. No hosted/Neon/production database was touched.
