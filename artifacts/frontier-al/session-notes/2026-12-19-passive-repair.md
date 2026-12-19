# 2026-12-19 — passive influence repair

- Found while confirming the weapon-damage plan: `repairInfluence` sat after an early return in `resolveBattles`, so it ran only when a battle was due, and counted all time since last mine/claim on every pass.
- Now: at most once a minute, only time since the previous pass, `influenceRepairRate` points per day. Same rule added to MemStorage.
- Test: `server/storage/passive-repair.spec.ts`.
- Next: weapon damage settlement (see `docs/HANDOFF.md`).
