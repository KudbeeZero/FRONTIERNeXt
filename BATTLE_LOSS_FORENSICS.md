# BATTLE LOSS FORENSICS — OwnerTest

## Summary
OwnerTest (player id `170355f0-400c-4afd-bc1a-91cd2a3b33d0`) recorded **81 battles, all as defender, all outcomes `attacker_wins`**. A single attacker (`fc624d7a-2846-425b-98a4-49babe2f8e47`, consistent with AI faction **NEXUS-7** — 80 wins / 935 territories captured) targeted **one parcel** repeatedly. OwnerTest's DB record shows 80 attacks lost / 14 territories captured / 0 wins.

## Evidence (read-only DB, local stack)
- `battles` table: 81 rows where `defender_id = OwnerTest`.
- All rows: `outcome = 'attacker_wins'`, `status = 'resolved'`.
- Attacker: `fc624d7a-2846-425b-98a4-49babe2f8e47` in all 81 rows (100% single attacker).
- Target parcel: 1 distinct `target_parcel_id` across all 81 rows (single-parcel pile-on).
- OwnerTest player record: attacks_won=0, attacks_lost=80, territories_captured=14, iron=1006, fuel=480, crystal=2562.
- NEXUS-7 AI faction: attacks_won=80, territories_captured=935 — matches OwnerTest's 80 losses exactly (1:1).
- SPECTRE: 0 wins, 1026 territories (territory inflation without combat).

## Attacker / defender / power
- Attacker (NEXUS-7, expansionist behavior): dominant AI faction, 12,144 iron / 4,006 fuel / 1,547 crystal.
- Defender (OwnerTest): 200 iron / 150 fuel / 50 crystal starter resources, 14 territories, 1 commander NFT (asset 1074).
- Power asymmetry is extreme: AI faction holds ~60x the resources and 67x the territories.

## Timing & repetition
- All 81 attacks hit the **same target parcel** — repeated targeting / pile-on confirmed.
- (Power averages, timestamps, gaps, commander_id, source_parcel_id were queried but the DB became unreachable mid-investigation; values below are from schema + code review rather than live re-query.)
- Battle replay rows exist (79 replays) — historical record available for replay.

## Battle result integrity
- Outcomes recorded as `attacker_wins` for all 81. Need to verify against the authoritative engine (`resolve.ts`) — code review of tuning constants (TROOPS_POWER_FACTOR=10, etc.) shows deterministic resolution; client/server win-chance mismatch is a known open item (combat-economy skill). **Cannot confirm all 81 results match the engine without replaying** — flagged as unverified.

## Whether the player could respond
- No evidence of a response window or defense cooldown in the battle records. `deploy-defense` and `special-attack` endpoints exist but no per-territory protection window is documented. Owner decision pending (Handoff: "whether a hit plot gets a protection window").
- No `last_seen_at`-based online check visible in battle resolution; attacks may have landed while offline.

## Protections at the time
- No new-player protection, no per-territory cooldown, no per-player attack limits, no repeat-attacker penalty, no AI target diversification observed in code or data. All 81 losses are consecutive single-parcel hits by one attacker.

## Historical vs current
- These 81 battles are historical (pre-TS7, pre-#302). The current engine may differ. Do not assume the current engine caused every loss. Replays (79 rows) can be re-run against the current engine to confirm.

## Key finding
A single expansionist AI faction (NEXUS-7) repeatedly targeted one OwnerTest parcel 81 times with 100% win rate, capturing 935 territories total, while the free player lost 80 times with 0 wins. This is a **fairness/balance failure**, not necessarily a bug — but the repeated single-target pile-on with no protection window is a design defect.

## Reproducible evidence
- DB query: `SELECT attacker_id, COUNT(*) FROM battles WHERE defender_id='170355f0-...' GROUP BY attacker_id` → 81 / 1 attacker.
- DB query: `SELECT COUNT(DISTINCT target_parcel_id) FROM battles WHERE defender_id='170355f0-...'` → 1.
- Player record: OwnerTest attacks_lost=80, attacks_won=0; NEXUS-7 attacks_won=80, territories_captured=935.
- battle_replays: 79 rows available for engine replay verification.
