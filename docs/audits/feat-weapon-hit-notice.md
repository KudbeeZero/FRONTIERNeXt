# Audit — feat/weapon-hit-notice

## Problem
A missile lowered a plot's influence and nobody told the owner.

## Change
- A hit records a `weapon_hit` game event, `playerId` = the plot's owner. `GameEvent.playerId`
  is otherwise the actor. No migration (`game_events.type` is `varchar(30)`).
- The game state always carries the 50 newest hits on top of its 50 newest events, so other
  activity cannot push a hit out before an offline owner returns.
- The owner gets a pop-up (`client/src/lib/weaponHitNotice.ts`) that stays until closed,
  once per hit per browser. The hit is also listed under Events for everyone.
- The toast close button is now visible on small screens (it only appeared on mouse hover).
  This applies to every toast.

## Checklist
- [x] Tests written first, failed, then passed.
- [x] `check` exit 0; client 566 passed; server 735 passed / 26 skipped; coverage gate passed
      (94.55% lines); `build` exit 0.
- [x] Real Postgres: `applyWeaponDamage` wrote the event; it came back from `getGameState`.
- [x] Browser: pop-up shown after the intro, closes, listed under Events; phone width checked.
- [x] No funds, auth or schema-migration changes.
- [ ] Not tested on production.

## Limits
- A new browser or device shows past hits once more (the "seen" mark is stored locally).
- Only one toast shows at a time, so a later one replaces this; Events still lists the hit.
- A hit older than the 50 newest hits across all players is not announced.
