# Self-audit — feat/weapon-damage-settlement

**Verdict:** PASS (checks green locally; CI to confirm). Plan approved by the owner before coding.

## Claims vs evidence
- ✅ A shot changes the target plot on arrival, once — `settlement.spec.ts`; real shot through `/api/weapons/fire` on a local server + Postgres: Meteor Apex (460), influence 100 → 77, unchanged 4 s later, owner unchanged.
- ✅ Loss is `damage/20` less defense, minimum 1, never below 20 — spec.
- ✅ Only other owners' plots (player or AI); intercepted shots do nothing — spec.
- ✅ A failed save is retried on the next sweep — spec.
- ✅ Resolver math untouched — no change under `server/engine/battle` except one new constant; server suite green.

## Tests
Server 732 passed / 26 skipped; client 559; `check` 0; `coverage:server` passed.

## Scope creep
Glossary entry for Influence.

## Untested assertions
- The 1 s route sweep has no unit test (covered by the live shot only).
- DbStorage row lock under two simultaneous hits.

## Security
No new endpoint, input, funds, ASA or auth change. Firing cost is unchanged.

## What I could NOT verify / known limits
- Production. The globe or plot screen updating live in a browser.
- In-flight shots are lost on restart; a database outage longer than about 8 s at impact loses that hit.
- Mining writes influence from its own earlier read, so a hit landing mid-mine could be overwritten.
- A plot bought while a missile is inbound takes the hit.
- No fire cooldown: repeated shots can hold a plot at 20 (still earning, less mining).
