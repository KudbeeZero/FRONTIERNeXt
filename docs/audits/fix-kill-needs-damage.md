# Audit — fix/kill-needs-damage

## Problem
Every landed shot counted as a kill, even one that cost the target nothing (unowned plot,
the attacker's own, or one at the 20% floor), so badges could be built on your own land.

## Change
`settlement.ts` credits the kill, long-range and precision stats only when
`applyWeaponDamage` reports that another owner's plot lost influence. Owner approved.

## Checklist
- [x] Three tests written first and failed, then passed.
- [x] `check` exit 0; client 571 passed; server 747 passed / 26 skipped; coverage gate
      passed (94.64% lines); `build` exit 0.
- [x] Local server with real Postgres: a damaging shot gave 1 kill, a following shot at a
      floor plot gave none.
- [x] Server only; no funds, ASA, auth or transfer code.
- [ ] Not tested on production.

## Still open
- Shots fired still count wherever they land, so the Quartermaster badge (volume of fire)
  rises from any target. That is its stated purpose.
- Kills earned before this change stay on players' profiles.
