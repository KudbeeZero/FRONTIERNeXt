# 2026-12-25 — AI-01: one authorization path and atomic launch for AI attacks (flag off)

Unit AI-01 of `docs/FRONTIER_AI_CIVILIZATION_PLAN.md`. Branch `feat/ai01-launch-atomicity`, based on `main` `c2d5654` (AI-02 step 1, #354, is in). Everything is behind `AI_LAUNCH_ATOMIC`, which defaults off; off means `main`'s behaviour, for the AI and for humans. No table, no migration, no subplot code, no change to a human attack rule.

## What the code does today (PROVEN, file:line on `main` `c2d5654`)

- `server/storage/db.ts:1590` `deployAttack` runs in ONE transaction. The attacker row is locked at `:1594` (`tx.select().from(playersTable).where(eq(playersTable.id, action.attackerId)).for("update")`).
- Two AI bypasses live in it: the attack cooldown is skipped for an AI (`:1608`, `!attackerRow.isAi && …`) and so is the concurrent-attack cap (`:1625`, `if (!attackerRow.isAi)`).
- `server/storage/ai-engine.ts:509` `launchAttack` is the only caller of `ops.deployAttack` in the engine (`:538`). It writes `attackCooldownUntil` AFTER the deploy returned, outside its transaction (`:557-559`). Between the engine's read of the cooldown (`:366`) and that write, a second tick or process can launch for the same faction. The global cap (`AI_MAX_ACTIVE_BATTLES`, `:371`, `:523`) is a count taken at the start of the tick.
- `server/dev/routes.ts:186` (the dev enemy tool, #347) authorizes with `authorizeEnemyStrike` (`dev/enemy.ts:70`, which calls `authorizeAttack`), then calls `storage.deployAttack` with an AI attacker and no launch options: cooldown and caps are bypassed, and nothing is atomic with the launch.
- Production uses `DbStorage` only (`server/storage.ts:17`; it throws without `DATABASE_URL`). `MemStorage` (`mem.ts:852`) is exported and used by tests only. It is out of scope here (see "mem.ts"), and a test pins that.
- `shared/schema.ts:525` `attackActionSchema` is the client body. It parses the human routes at `routes.ts:1984` and `:2013`. The human route calls `storage.deployAttack(action)` with one argument (`routes.ts:2040`).
- `battles.id` is `varchar(36) PRIMARY KEY` (`db-schema.ts:364`); the battle id is generated inside `deployAttack` (`randomUUID()`).
- No `pg_advisory*` call exists anywhere in the package today.

## Design

Flag `AI_LAUNCH_ATOMIC` (exactly `"true"` turns it on), read by the engine, the dev route and `deployAttack`. New pure module `server/engine/ai/atomicLaunch.ts` (no database, no thresholds of its own).

1. **One authorization function.** With the flag on, `launchAttack` builds the input with `buildAttackInput` (the builder AI-02 and the shadow use) and calls `authorizeAttack` for EVERY AI attack (assault, raid, expedition, reconquest, counterattack: all go through `launchAttack`; a source-scan spec proves there is no other `deployAttack` caller). Any refusing verdict means no deploy. The dev tool already authorizes with the same function; it now also takes the atomic path below.
2. **Server-only launch options.** `deployAttack(action, aiLaunch?)` takes `AiLaunchOptions { operationId, cooldownMs, now? }` as a SECOND parameter. `AttackAction` and `attackActionSchema` are untouched; the human routes pass one argument. A spec pins both.
3. **Bypass closed.** With the flag on, an AI attacker row without `aiLaunch` is refused, and a human attacker with `aiLaunch` is refused. With the flag off nothing changes (the bypass stays, which a test proves, so the flag is what closes it).
4. **Cooldown inside the transaction.** After the attacker row is locked, the cooldown is read from the LOCKED row and refuses if `now < attackCooldownUntil`; the new value `now + cooldownMs` is written in the same `UPDATE` as the debit, before commit. With the flag on the engine's after-deploy cooldown write is not made (no double write, nothing outside the transaction). A refusal changes nothing, so a refused launch does not consume the cooldown window.
5. **Caps under ONE advisory lock.** Before the attacker row is locked, an AI launch takes `pg_advisory_xact_lock(AI_LAUNCH_LOCK_KEY)`, one fixed key (`7410001001`, derived by hand and documented in the module; there is no other advisory lock in the package, so no collision). Then, inside the lock, it counts pending battles of this faction (cap `MILITARY_POLICY.maxInFlightPerFaction`) and of every AI faction (cap `MILITARY_POLICY.maxInFlightGlobal`) and refuses at the cap. Decision to confirm with the lead: the lock is ONE key, not one per faction, because the global cap spans factions and the per-faction cap is already serialised by the attacker row lock; a per-faction key would leave the global cap racy. Lock order is always advisory lock, then rows, so it cannot deadlock with itself; human attacks never take it. The cap numbers are not re-typed: the in-transaction verdict is `authorizeAttack` itself, restricted to ATTACKER_COOLDOWN, FACTION_IN_FLIGHT_CAP and GLOBAL_IN_FLIGHT_CAP (the same selection technique as `humanProtection.ts`).
6. **Operation id.** `battles.id` is already a unique primary key, so the operation id IS the battle id: no table, no migration. Inside the lock, if a battle with that id exists for the same attacker, `deployAttack` returns it (an idempotent replay: no second battle, debit, cooldown write or event); if it belongs to another attacker the launch is refused; the primary key is the backstop. The engine generates one id per launch.
7. **mem.ts.** Out of scope: production never constructs `MemStorage`. Not unified with `db.ts` (hard rule). A spec asserts `storage.ts` constructs only `DbStorage`.
8. **Dev enemy tool.** With the flag on, the strike passes `aiLaunch` so it obeys the same cooldown and caps atomically; it already authorizes first. Flag off: unchanged.

## Not in this unit

AI-03 (resources and caps for territory), the tick re-entrancy lock from the test plan (test 7: the flag-on launch is already serialised per launch; the overlapping-tick guard is a separate decision), the admin route `POST /api/game/ai-turn`, any index or table, and turning anything on for the shared stack.
