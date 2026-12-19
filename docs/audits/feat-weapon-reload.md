# Audit — feat/weapon-reload

## Problem
The catalog gives every weapon a `cooldownMs`, and nothing enforced it, so a weapon could
fire as fast as requests arrived.

## Change
- A weapon cannot fire again until its `cooldownMs` has passed (missiles 25–55 min,
  artillery minutes, loitering drones 30–60 s). The values are unchanged.
- `PlayerWeaponProfile.lastFired` (spec id → time) is saved with the player, so a server
  restart does not reset it. No migration (`weapon_profile` is JSON).
- One shot at a time per player while it is being saved, so two simultaneous requests
  cannot both pass the check. This holds within one server process.
- `updateWeaponProfile` locks the row, so a concurrent upgrade cannot drop `lastFired`.
- The strike window disables a reloading weapon and counts down.

## Checklist
- [x] Tests written first, failed, then passed.
- [x] `check` exit 0; client 568 passed; server 739 passed / 26 skipped; coverage gate
      passed (94.6% lines); `build` exit 0.
- [x] Real Postgres, local browser: shot fired from the plot card; button then disabled
      with a countdown; a second request sent straight to the API got 400.
- [x] No funds-transfer, auth or migration changes. ASCEND is not charged for a refused shot.
- [ ] Not tested on production.

## Limits
- This paces each weapon; it does not protect a plot. Several weapons, or a fast drone,
  can still push a plot to the influence floor.
