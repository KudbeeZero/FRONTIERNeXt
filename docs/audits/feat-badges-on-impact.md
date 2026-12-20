# Audit — feat/badges-on-impact

## Problem
A kill, and the long-range and precision hits that feed badges, were credited when a
missile was launched, while its damage lands on arrival (roadmap M2-2).

## Change
- Launch counts `shotsFired` only; `settlement.ts` credits the hit when it lands.
- New `addWeaponStats` (db and mem): adds under a row lock, so a shot landing while
  another is being fired cannot erase either count.
- Armory and strike window re-ask for the catalog each time they open (it was cached
  until the next shot or reload, which would have hidden a landed kill).

## Checklist
- [x] Tests written first and failed (server `impactCredit.spec.ts`, client
      `weaponCatalogQuery.spec.ts`), then passed.
- [x] `check` exit 0; client 571 passed; server 744 passed / 26 skipped; coverage gate
      passed (94.64% lines); `build` exit 0.
- [x] Local server with real Postgres: 0 kills just after launch, 1 after arrival; 20
      simultaneous adds all counted.
- [x] Local browser: each armory opening made one new catalog request.
- [x] No funds, ASA, auth or transfer code touched. What counts as a kill is unchanged.
- [ ] Not tested on production or on a phone.

## Behaviour to know about
- A shot in flight when the server restarts now gives no kill (it already did no damage).
- Saving a kill is not retried: a retry would apply the damage twice.
- An armory left open while the missile lands updates on its next opening.

## Still open
- A hit on an unowned plot, your own, or one at the 20% floor still counts as a kill, as
  before, so badges can be farmed. Owner to decide.
- Interceptions are still credited at launch.
