# 2026-12-24 — Close the dev-tool AI attacker path (`POST /api/dev/tools/enemy`)

## Why
`POST /api/dev/tools/enemy` (`server/dev/routes.ts`) let an AI faction attack a human on a local stack. It credited the faction +30 iron and +20 fuel first, so the faction never paid; it skipped every rule the real AI is held to (cooldown, new-player shield, offline, last plot, in-flight cap, faction membership); and it left nothing that said the attack came from a tool. It is the probable source of the two unexplained VANGUARD attacks in the AI civilization plan (2.4). The real AI engine is untouched by this unit.

## What changed
- **Off by default.** The route answers 404 unless `DEV_ENEMY_TOOL` is exactly `1` or `true`, checked on every request, in addition to the existing dev-tools guards (`APP_ENV=local`, LocalNet, loopback database and ALGOD, loopback request). `ENV_VARS.md` documents it.
- **No credit.** The faction pays the cost from its own stock (`deployAttack` deducts it and refuses when it cannot).
- **Authorized first.** `server/dev/enemy.ts` reads the real tables and calls `authorizeAttack` (`shared/aiGovernance.ts`) before anything is written: target `kind: "parcel"`, human protection ON, Officer rule OFF (the same policy the AI shadow mode judges), the faction's last attack and in-flight count from the `battles` table, all AI in-flight, the human's plots not already under attack, and the human's faction membership, account age, last activity and battle history read at the moment of the strike. A refusal returns HTTP 409 with `reason` and `allFailures`, and settles no plot, charges nothing and launches nothing. The tool fails closed: a failed read refuses the strike.
- **A record.** An allowed strike writes the normal battle and `attack` event (from `deployAttack`) plus an `ai_action` event whose text starts `[dev tool]`, so the origin can be told from the engine's own strikes.
- The strike aims at the first plot of the player that is not already under attack (it used the first plot, which could be one already under attack).

## Not changed
`ai-engine.ts`, the shadow module and `shared/aiGovernance.ts` are untouched. No migration, no new table, no funds, ASA, ASCEND or chain call. No client change. The settle half of the tool (an AI faction takes a nearby free plot with no cost) is unchanged apart from now being behind the same flag; it still bypasses the AI land-acquisition limits (6 a day, 2 h apart, caps, human reserve), which is acceptable only because the whole route is off by default and local.

## Consequence for testers
With human protection on, the dev "Enemy attacks me" button is refused for most test accounts: a player younger than 48 h (NEW_PLAYER_SHIELD), one who has not played in the last 10 minutes (OFFLINE_TARGET), one with a single plot (LAST_PLOT), one who joined the attacking faction (AFFILIATED_TARGET), and a second strike while the first is in flight or inside the 30-minute human cooldown. The 409 body names the rule. That is the intended behavior; there is deliberately no override.

## Tests
- `server/dev/enemy.db.spec.ts` (9 tests, real route on real Postgres, own throwaway database). Failing first against the unchanged route: 7 of 8 failed (a one-hour-old account was struck with HTTP 200 and no check; a faction with 0 iron and 0 fuel struck; the faction ended at 500/400 instead of 470/380 because the tool had credited the cost first; the off-by-default 404 did not exist). The 8th, settle-only, passed before and after and guards that behavior.
- `server/dev/enemy.spec.ts` (7 tests): the exact flag values, the route is gated before the shared guard and answers 404, authorization precedes the launch, no credit statement, no `Math.random`.
- Mutations, each turned a test red and was reverted: gate removed, credit restored, verdict ignored, human protection switched off, membership not read, in-flight not counted.
- Evidence: `C:\Users\domin\Downloads\testLM\FRONTIER_EVIDENCE\dev-enemy-gate\` (`red-run-before-change.log`, `green-run-after-change.log`).

## Follow-ups (not in this unit)
- The engine's activation unit (atomic authorization, durable cooldown and in-flight counter, tick lock) still needs an additive migration and owner approval.
- `docs/FRONTIER_AI_CIVILIZATION_PLAN.md` 2.4 still describes the old behavior of this route; the lead owns that file.
