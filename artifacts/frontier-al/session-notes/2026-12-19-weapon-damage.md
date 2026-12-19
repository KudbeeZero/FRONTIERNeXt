# 2026-12-19 — weapon damage settlement (M2-1)

- `engagementStore.settle()` was only called by tests, so firing spent ASCEND and changed nothing.
- New: `server/weapons/settlement.ts`, swept every second; `applyWeaponDamage` in DbStorage and MemStorage; rule in `influenceAfterWeaponHit`.
- Owner-approved rule: `damage/20` influence less defense, floor 20, other owners only.
- Follow-ups: notify the owner, fire cooldown, persist in-flight shots, combat convergence.
