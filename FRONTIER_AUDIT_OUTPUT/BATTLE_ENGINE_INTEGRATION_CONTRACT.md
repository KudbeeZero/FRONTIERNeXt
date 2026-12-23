# Battle Engine Integration Contract (v0.1, candidate) — Claude, 2026-12-23

**Audience:** Kilo (cinematic Battle Command), Codex (Commander Genesis / equipped Commander), anyone wiring the live server.
**Status:** every rule below is implemented as executable, tested candidate code in `FRONTIER_AUDIT_OUTPUT/candidate/battle/` and **simulation only**: nothing here is active in the live game, nothing writes to a real database, and no economic rule is switched on. The HTTP/WebSocket surface in §6–7 is a *proposal*; the engine, events, calculations and schemas behind it already exist and are tested.

## 0. The five rules (read these first)
1. **One combat model.** Every power, probability and outcome comes from `calc.ts` (`computeBattle`). Clients display `breakdown` and `forecast` objects; they never recompute them. Kilo must not introduce modifiers, odds or outcomes of its own.
2. **The server owns time and outcomes.** Phases advance only by server events stamped with their scheduled deadline. The browser never decides a result; animation progress is a pure function of server time (`positionAt`).
3. **Events are the truth.** A battle is an append-only, hash-chained event log. State is a fold of the log. The cinematic renders events; it can verify any result from the log alone (`replayVerify`).
4. **Ownership is never an output of a battle.** A military victory produces pillage, timed effects, morale and at most an *occupation*. No event or effect in the engine can change a plot's owner or NFT.
5. **Exactly once.** Every modifier has a unique id per battle; applying one twice throws. Every command is idempotent; every world effect is idempotent by id.

## 1. Rule versions (historical results never change)
| `rulesId` | Meaning | Used for |
|---|---|---|
| `legacy-v1` | Reproduces `main` (c1dae3d) exactly, including its flaws (structures counted twice, defender Commander ignored, no tactical input) | Every battle already in the database; replays; **verified: 21 of 21 real stored battles recompute identically and 20 of 20 seeded resolutions replay to the same random factor and outcome** (`results/battle-historical-recalc.txt`) |
| `authoritative-v2` | Corrected model: each modifier once, defender Commander counts, tactical actions are explicit modifiers, forecast is exact | New battles, once the owner approves activation |

A battle stores its `rulesId` in `PLANNED`; resolution and replay always use the stored version. `legacy-v1` accepts no tactical modifiers.

## 2. Identities (no competing identity model)
```ts
interface CommanderRef { id: string; attackBonus: number; defenseBonus: number; genesisProfileId?: string | null }
```
- `id` is **Codex's equipped Commander id** — the single source is the equipped-identity resolver in `server/commander/equippedIdentity.ts` (commit 1fe9735). The battle engine only *reads* it through the `WorldPorts.commander(playerId)` port; it keeps no identity table of its own.
- **Attacker's Commander** is snapshotted into `PLANNED.data.attackerCommander`. **Defender's Commander** is snapshotted into `ENGAGEMENT_STARTED.data.defenderCommander` (what is equipped when the forces arrive). Changing Commander mid-battle changes nothing.
- `genesisProfileId` is a **label only**. Genesis effects stay "inactive" (as Codex's UI states) until the owner decides otherwise; the engine adds no Genesis-derived number to any calculation.
- `attackBonus` / `defenseBonus` are **flat power** (same unit as one troop = 10 power). This matches today's code for attack (`resolve.ts`); the docs that call it a percentage are wrong. Owner decision still open (§18).

Other ids: `battleId` = `bat_` + first 12 hex of SHA-256 of the **idempotency key of the PLAN command** (a retried PLAN returns the same battle). `eventId` = `${battleId}:${seq}`. `seed` = `hashSeed(battleId, planTs)` (the server's own function). `plotId`/`subplotId` identify the target (`subplotId` is carried; sub-plot battles keep their existing resolver until migrated).

## 3. State machine
```
PLANNING ─commit→ MOBILIZING ─60 s→ IN_TRANSIT ─(roll at ½ transit)→ [DETECTED] ─arrival→ ENGAGEMENT ─60 s→ TACTICAL_RESPONSE ─150 s or both locked→ RESOLVING ─30 s→ COMPLETED
PLANNING|MOBILIZING ─cancel / planning expires (5 min)→ CANCELLED      IN_TRANSIT|DETECTED|ENGAGEMENT ─withdraw→ WITHDRAWN
```
Default timeline: mobilize 60 s, transit 300 s, engagement 60 s, response 150 s, resolve 30 s = **600 s from commit to result — identical to today's `BATTLE_DURATION_MS`**. Locking both sides shortens the response window.

| From | Event (type) | Trigger | Actor | Deadline / notes |
|---|---|---|---|---|
| — | `PLANNED` | `PLAN` command | attacker | expires 300 s later → `CANCELLED(planning_expired)` |
| PLANNING | `COMMITTED` | `COMMIT` | attacker | reserves iron/fuel/crystal/troops (ledger debits) |
| MOBILIZING | `TRANSIT_STARTED` | deadline | server | +60 s |
| IN_TRANSIT | `DETECTION_ROLLED` | deadline (½ transit) | server | `detected = forced \|\| roll < chance`; chance 0.75 with radar, 0.15 without; forced if recon + radar; roll from `hashSeed(seed,"detect")` |
| IN_TRANSIT/DETECTED | `ENGAGEMENT_STARTED` | deadline (arrival) | server | snapshots the defender's Commander |
| ENGAGEMENT | `RESPONSE_OPENED` | deadline | server | opens the tactical window |
| TACTICAL_RESPONSE | `RESOLUTION_STARTED` | deadline, or both `SIDE_LOCKED` | server | freezes `facts` (plot, effects, stored resources, garrison, splash targets) into the log |
| RESOLVING | `RESOLVED` | deadline | server | computes from the log only; emits all world effects and deferred obligations |
| COMPLETED | `OBLIGATION_DUE` | due time | server | e.g. evacuated resources return +20 min |
| any active | `TACTICAL_ACTION`, `SIDE_LOCKED` | command | player | see §5, §9 |
| IN_TRANSIT/DETECTED/ENGAGEMENT | `WITHDRAWN` | `WITHDRAW` | attacker | refund: troops 100 %, iron/fuel 50 %, crystal 0 |
| PLANNING/MOBILIZING | `CANCELLED` | `CANCEL` | attacker | refund 100 % if mobilizing |

**Invariants (all tested):** every transition is stamped with its scheduled deadline (a restarted server writes the identical log); a command is judged against the phase the deadlines have produced; terminal states accept nothing; `tick(now)` is idempotent; the hash chain (`prev`/`hash`) detects any edit, gap or reorder.
**Known limitation:** facts are read from the world when the transition is *executed*, not at the deadline. Run `tick` on a short timer (≤ 5 s, like today's battle resolver) and read inside the same transaction as the append.

## 4. Event envelope
```ts
interface BattleEvent { id: string; battleId: string; seq: number; ts: number; type: EventType; actor: string /* "server" or playerId */;
  data: object; effects: WorldEffect[] /* never sent to clients */; key?: string; keyHash?: string; prev: string; hash: string }
```
`RESOLVED.data` = `{ outcome, randFactor, calc: BattleCalc, resolution, pillaged, notes, flags, fingerprint, occupied, liberated, ownershipChanged: false, obligations, sheet }`.

## 5. Calculation breakdown (what the UI shows)
```ts
interface Step { id: string; label: string; op: "base"|"add"|"mul"|"cap"|"floor"; value: number; after: number }
interface Breakdown { total: number; steps: Step[] }
interface Forecast { winProbability: number /* k/21, exact */; winningFactors: number; table: {randFactor:number; adjustedAttack:number; wins:boolean}[]; ratio: number }
interface BattleCalc { rules: RulesId; attack: Breakdown; defence: Breakdown; defenceLevel: Breakdown; forecast: Forecast }
```
- Attack = (troops×10 + iron×0.5 + fuel×0.8 + crystal×1.2 + Commander flat) → tactical adds → ×0.9 if the target has radar → ×0.85 if the attacker's morale is down → tactical multipliers.
- Defence = level×15 (level = base + structures: turret 3, shield generator 5, fortress 8 per level − active EMP) → pre-terrain tactical adds → ×terrain (**server table**: mountain 1.4, volcanic 1.3, tundra 1.2, forest 1.1, swamp 1.1, plains 1.0, desert 0.9, water 0.5) → ×0.9 siege pressure → + defender Commander (flat) → tactical adds → tactical multipliers. `legacy-v1` additionally adds 5 per structure level a second time.
- The server draws the random factor from 21 integers (−10…+10); the attacker wins iff `attack×(1+r/100) > defence`. **Forecast = the exact count**, so the client's `A/(A+D)` is retired (it is off by up to 47 points: `results` of `calc.test.mts`).
- The client/shared `biomeBonuses.defenseMod` table disagrees with the server on 4 of 8 biomes (mountain 1.3/1.4, volcanic 0.8/1.3, swamp 0.6/1.1, water 0.7/0.5). Use the server table; do not read `defenseMod` for combat.
- `fingerprint` = hash of the calculation; clients may show it; `replayVerify` recomputes it.
- Every modifier id is unique per battle; ids: `atk:troops|iron|fuel|crystal|commander:<id>|radar|morale`, `def:level|biome|siege|commander:<id>|structures_again(v1)`, `level:base|<structure>|emp|damage`, and `attack:<action>` / `defence:<action>` for tactical modifiers.

## 6. HTTP surface (proposed; all JSON; mutating calls require `Idempotency-Key`)
| Method & path | Body → result | Notes |
|---|---|---|
| `POST /api/battles` | `{ plotId, subplotId?, objective: OffenseId, commit: {troops, iron, fuel, crystal}, sourcePlotId? }` → `{ battleId }` | runs the protection policy (§10); `PROTECTED:<code>` on refusal |
| `POST /api/battles/:id/commit` · `/cancel` · `/withdraw` · `/lock` | `{ expectedSeq? }` | idempotent |
| `POST /api/battles/:id/actions` | `{ actionId, params? }` | one decision per action per side; ally uses `params.allyId = self` |
| `GET /api/battles/:id` | → role-filtered state (never `detection` to the attacker) | phase, deadline, own decisions, forecast preview |
| `GET /api/battles/:id/events?afterSeq=N` | → role-filtered events | resume after reconnect |
| `GET /api/battles/:id/forecast` | `?extra=fortification,reinforcement:5` → `BattleCalc` | **read-only**; same function as the resolver |
| `GET /api/battles/:id/verify` | → `Verification` | recomputes the result from the log |
| `GET /api/plots/:plotId/protection` | → `{ ok } \| { code, reason, until }` | for the planner UI |
| `GET/PUT /api/commander/standing-orders` · `GET …/audit` | see §11 | |
| `GET /api/resources/statement?from&to` | → per-resource sources/sinks with entries | §8 |
Errors: `NOT_FOUND FORBIDDEN PHASE DUPLICATE_ACTION COOLDOWN INSUFFICIENT INVALID PROTECTED CONFLICT TERMINAL LOCKED` (+ `message`). A repeated request with the same key and payload returns the first result with `duplicate: true`; the same key with a different payload is `CONFLICT`. Today's route (`routes.ts` → `deployAttack`) stays for `legacy-v1` until the owner switches.

## 7. WebSocket (proposed)
One envelope on each player's channel (and a redacted public channel for the War Room): `{ t: "battle", battleId, seq, ts, type, data }` where `data` is the role-filtered event. Extra notification types (not battle events): `battle:detected` (defender; carries the response deadline), `battle:window_open` (both; `deadlineTs`), `battle:resolved`, `standing_order:executed`, `occupation:started|ended`, `protection:blocked`. **Reconnect:** the client sends `lastSeq` per battle; the server replays `events?afterSeq=lastSeq`. Delivery is at-least-once; clients dedupe by `eventId`.

## 8. Resources and commitments
Ledger kinds: sources `mine collect building_output faction_bonus pillage_gain battle_refund evacuation_return ally_transfer_in starting_grant`; sinks `battle_commit tactical_cost pillage_loss upgrade_spend evacuation_cost evacuation_out repair_cost standing_order_spend ally_transfer_out occupation_upkeep storage_overflow sabotage_loss`.
- **COMMIT** debits `commit + objective cost` as `battle_commit` and removes the committed troops. Nothing is charged at PLAN.
- Each tactical action debits its cost as `tactical_cost` (or `standing_order_spend` when executed by orders); an ally pays from **their own** wallet.
- **RESOLVED** posts pillage (`pillage_loss` on the plot account `plot:<id>`, `pillage_gain` to the attacker), evacuation out/back, troop returns/losses.
- Every entry has a unique id derived from its event, so replay never double-charges. **Reconciliation holds exactly:** `opening + Σ entries = closing` per player (tested; demo shows discrepancy 0).
- Troops are a separate pool (`troops` effects), not yet a ledger resource: add `troops` as a fourth resource before the Command Center shows a unified statement.
- Mining parity: `miningYield` matches the real `mineResources` on 1,500 random plots (`results/battle-mining-verify.txt`); one plot is mined per AI turn, income does not scale with territory (§13).

## 9. Actions
Eight offensive objectives and eight defensive actions, each with requirements, cost, cooldown, duration, countermeasure, strategic effect, failure and recovery (generated from `actions.ts`; **simulation-only, unbalanced**).

### Offense
| Action | Requirements | Cost | Cooldown | Duration | Countered by / counters | Strategic effect | Failure | Recovery |
|---|---|---|---|---|---|---|---|---|
| **Reconnaissance** (`recon`) | A Commander is equipped; Target is within sensor range | 10 fuel | 5 min | instant | decoys | Reveals the target's exact defence calculation (every step) and forecast before committing forces; no power change. | A target with radar detects the probe: the battle is marked DETECTED and the defender is warned. Decoys make the report wrong (defence shown 20 % low). | None needed; the fuel is spent. The report stays valid until the target changes. |
| **Resource raid** (`resource_raid`) | At least 1 troop; Target has stored resources | 20 iron, 1 troops | 10 min | instant | resource_evacuation | Light force (attack ×0.7) that takes 45 % of stored resources on a win instead of 30 %, with no defence damage and no occupation. | On defeat the raid force is lost and nothing is taken. | None: a raid leaves no lasting effect on the plot. |
| **Precision strike** (`precision_strike`) | At least 5 troops; 10 crystal for targeting | 15 fuel, 10 crystal | 20 min | instant | decoys | Attack ×1.1, ignores the target's terrain bonus and bypasses its shield; on a win damages one structure level instead of the whole plot. | On defeat the crystal is lost. | Structure damage is a timed effect that expires (it never alters base levels). |
| **Full assault** (`full_assault`) | At least 10 troops | 40 iron, 30 fuel | 15 min | instant | fortification, counterattack | Attack ×1.25: the strongest single blow, at the price of heavy losses. | On defeat 100 % of the committed troops are lost (50 % for other objectives) and the attacker's morale suffers double. | Morale debuff expires on its normal timer; troops are not recoverable. |
| **Sabotage** (`sabotage`) | At least 2 troops; Not usable if the target is already warned (DETECTED) | 20 iron, 8 crystal | 30 min | 30 min | emergency_repair, decoys | Covert strike team (attack ×0.6). On a win the target's mining yield is halved for 30 minutes (a timed effect that refreshes, never stacks, never alters the stored multiplier). | If the strike is DETECTED it is aborted: the cost is lost and nothing happens. | Expires after 30 minutes; emergency repair clears it immediately. |
| **Siege** (`siege`) | At least 2 troops; A friendly plot within 0.11 rad | 50 iron, 40 fuel | 60 min | 60 min | fortification, allied_assistance | Attack ×0.9 now, but the target's defence is ×0.9 for 60 minutes and up to 3 nearest enemy plots lose 1 defence level for 60 minutes (nearest-first by real distance). | A defeated siege still applies its pressure unless an ally is assisting. | All siege effects are timed and expire; no base level is ever reduced. |
| **Blockade** (`blockade`) | At least 3 troops; A friendly plot within 0.11 rad | 30 iron, 30 fuel | 45 min | 120 min | allied_assistance, counterattack | Attack ×0.8. On a win the target's collection is halved for 2 hours while the blockader pays 5 fuel per 10 minutes. | If the upkeep cannot be paid the blockade lapses at once. | Ends at 2 hours, on lapse, or when an ally relieves the plot. |
| **Temporary occupation** (`temporary_occupation`) | At least 5 troops (half stay as the garrison); Not against a protected or newly established plot | 40 iron, 30 fuel | 60 min | 1440 min | counterattack, allied_assistance | On a win the plot is OCCUPIED, not taken: the NFT owner never changes. The occupier receives 30 % of its production and pays upkeep (see occupation.ts). | On defeat the garrison troops are lost and there is no occupation. | Ends after 24 hours, by liberation, or when the occupier cannot pay; the owner then holds a recovery shield. |

### Defense
| Action | Requirements | Cost | Cooldown | Duration | Countered by / counters | Strategic effect | Failure | Recovery |
|---|---|---|---|---|---|---|---|---|
| **Reinforcement** (`reinforcement`) | Troops available at the defender's base; 1–20 troops | 2 iron, 1 troops | 10 min | instant | — | Adds 10 defence power per troop (flat, after terrain), the same exchange rate attackers get. | If the defence loses, half the reinforcing troops are lost. | Surviving troops return to the base when the battle ends. |
| **Fortification** (`fortification`) | Iron and fuel in the base | 50 iron, 20 fuel | 30 min | 30 min | siege | +2 defence levels (scaled by terrain) for 30 minutes; against a siege it also cancels the siege's defence penalty. | None: the work is done even if the battle is lost. | The extra levels expire after 30 minutes; the base level is untouched. |
| **Shield activation** (`shield_activation`) | A Shield Generator on the plot | 25 fuel, 5 crystal | 30 min | instant | precision_strike | Attacker power ×0.9 for this battle. | A precision strike bypasses the shield: the cost is lost and there is no effect. | None needed. |
| **Counterattack** (`counterattack`) | At least 3 troops; An equipped Commander | 20 iron, 15 fuel, 1 troops | 20 min | instant | full_assault | A sortie that inflicts 8 casualties-worth of attack power per troop on the attackers. | If the defence loses, all sortie troops are lost. | Surviving sortie troops return after the battle. |
| **Resource evacuation** (`resource_evacuation`) | Stored resources on the plot | 15 fuel | 20 min | 20 min | — | 80 % of stored resources are moved out of reach: they cannot be pillaged. They come back after 20 minutes. | No downside: the fuel is spent even if the battle is lost, and nothing else is risked. | Evacuated resources return automatically (ledger entry) after 20 minutes. |
| **Emergency repair** (`emergency_repair`) | An active EMP or sabotage effect on the plot | 40 iron, 5 crystal | 30 min | instant | — | Clears active EMP and sabotage effects now (defence level and yield are back at their base values). | Nothing to repair: the cost is not charged. | Immediate. |
| **Decoys** (`decoys`) | 10 crystal | 10 crystal | 30 min | instant | — | Misdirects the attack (×0.95), cancels a precision strike's terrain bonus, makes reconnaissance report false data and aborts sabotage. | Against a plain assault the only gain is the small misdirection. | None needed. |
| **Allied assistance** (`allied_assistance`) | A consenting ally within range; The ALLY pays the troops and iron from their own wallet | 2 iron, 1 troops | 15 min | instant | blockade | Adds 10 defence power per allied troop; also lifts a blockade and a siege penalty on the plot. | If the defence loses, half the allied troops are lost (the ally's loss, not the owner's). | Survivors return to the ally. |


Countermeasures are **rules**, enforced by `interpret` and tested over all 65,536 action combinations: a shield is void against a precision strike; decoys cancel a precision strike's terrain bonus, falsify reconnaissance and abort sabotage; a detected sabotage is aborted; allied assistance lifts a blockade; fortification cancels a siege penalty; evacuation takes resources out of pillage reach.
`TACTICAL` params: `reinforcement|counterattack|allied_assistance` take `{ troops: 1–20, allyId? }`; the others take `{}`.
**Balance finding (not tuned away):** with each objective calibrated to ≈50 %, a 6-troop *reinforcement* cuts every attacker to 0 % — one defence answers everything (`results/battle-model-tests.txt` matrix). Its exchange rate (10 power/troop on both sides) and its loss rule are the levers; decide before activation.

## 10. Land: ownership, occupation, liberation, protection
- `OWNERSHIP` changes only by sale/transfer. **No battle effect can change it** (`assertOwnershipUnchanged` is checked in tests and by the demo).
- `OCCUPATION`: created by a won `temporary_occupation`; 24 h; the occupier gets 30 % of production and pays 5 fuel + 3 iron per 10 minutes (lapses if unpaid); half the committed troops stay as the garrison and add 10 defence each; the **controller** (occupier) is the defender of an occupied plot.
- `LIBERATION`: the owner (or an ally) wins a battle against the garrison, or pays the ransom (2 h of upkeep). Either way, and on expiry or lapse, the owner gets a **6 h recovery shield**.
- **Protection** (`canTarget`, identical for humans and AI): newcomer 72 h; inactive owners (14 d) cannot be occupied/besieged/blockaded/sabotaged; ≤ 3 attacks per plot and ≤ 2 per attacker per rolling 24 h; 30 min × consecutive defeats of shield (cap 4 h); recovery shield; AI faction shield; one battle at a time per plot. **The owner and the owner's allies can always liberate an occupied plot.**
- **Plot #1211 (investigated):** all 21 recorded battles are NEXUS-7 vs OwnerTest's plot at 41 vs 21 power — the attacker wins at every one of the 21 random factors. The engine picks the *weakest enemy plot in range* (`actExpansionist`) and #1211 is the only human plot in range; each win halves its defence (already 1), so it stays the weakest forever; the AI's only memory is "not while a battle is active", so it re-attacks on the first AI turn after the 10-minute battle ends. Gaps between starts are always 10 min + a whole number of 2-minute AI turns (12, 14, 16, 22, 24 …: 40 % gate). Through the policy, the real sequence yields **2 attacks instead of 21**, and a simulated AI day against one such plot drops from 110 battles to 2 (`results/battle-model-tests.txt`).

## 11. Commander standing orders (offline defence)
`StandingOrders { playerId, commanderId, doctrine, enabled, limits{perBattle, perDay, maxTroopsPerBattle, minReserve{iron,fuel,crystal,troops}, maxActionsPerBattle}, priorities, protectedPlots, emergency{actions, whenAttackerWinProbabilityAtLeast}, target, minGain, retaliation?, lockAfterActing }`.
Doctrines: `hold_the_line`, `guardian`, `calculated_response`, `retaliation`, `preservation` (behaviour on one battle: `results/battle-standing-orders.txt`).
- A **deterministic rule engine** (no randomness, no learning), reading the exact forecast, choosing only from the defensive catalog, through the same command interface with key `so:<battle>:<action>` (idempotent), booked as `standing_order_spend`, marked `via` in the log, with a reason trace per decision.
- **Bound to the equipped Commander:** if `commanderId` ≠ the equipped Commander (Codex's resolver), the orders are *suspended*, not transferred.
- **Cannot** touch a wallet, key, signing function or the chain (source-scan test); cannot exceed limits or the reserve; an ally's orders can only send allied assistance to plots the ally was given.
- `retaliation` may *propose* a counter-operation after a lost defence and commits it only if the player enabled `autoCommit`, inside the window, within limits and the protection policy.

## 12. Privacy boundaries (`viewFor`)
| Event | Attacker | Defender | Public / War Room |
|---|---|---|---|
| PLANNED, COMMITTED, TRANSIT_STARTED | full | nothing until DETECTED, then `{plotId, objective, attackerId}`; after the result a summary | after the result: summary |
| DETECTION_ROLLED | never (and the `DETECTED` phase label is hidden: shown as `IN_TRANSIT`) | `{detected:true}` only if detected | never |
| ENGAGEMENT_STARTED | yes | yes + attacker id | yes |
| TACTICAL_ACTION | own side only until the result; recon report only to the attacker | own side only until the result | `{side, actionId}` after the result |
| RESOLVED | full sheet | full sheet | `{outcome, fingerprint}` |
Ledger `effects` are never exposed. The server must apply the same filter to `GET /api/battles/:id` (never return `detection` to the attacker).

## 13. AI civilizations vs human rules (differences found by reading the code)
AI land purchase is free (the route charges only humans; 07b adds an iron/fuel cost); the AI mines **one plot per turn** inside a 40 % gate, so its income does not grow with territory; AI commits 1–2 troops per attack and has no Commander; AI plots carry no structures; one attack per 60 s cooldown and a global cap of 12 active AI battles; the AI has no protection rule at all. Patches 07a/07b + this contract's `canTarget` apply one policy to both.

## 14. Persistence proposal
`battle_events(battle_id, seq, ts, type, actor, data jsonb, effects jsonb, key, key_hash, prev, hash, PRIMARY KEY(battle_id, seq))` append-only; `battles` gains `rules_id` and a pointer to the event log; ledger entries as in §8 in `resource_ledger(id PRIMARY KEY, …)`. Append the event and apply its effects **in one transaction**; `recover()` re-applies effects idempotently if a crash splits them. Migration numbering: `0019` = #302, `0020` = Genesis, so `0021+`.

## 15. How Kilo consumes this
Render from `GET …/events` (or the socket) using `frames(role, events)` captions as a starting point; draw unit progress from `positionAt(events, serverTime)`; show `forecast` and `calc.*.steps` verbatim; show the `sheet` after `RESOLVED`; call `verify` to show a "log verified" badge; render only role-filtered data. **Do not** compute odds, damage, durations or outcomes in the browser; **do not** invent states beyond §3; ask for new events here first. Demo: `results/battle-demo.html` is a page rendered from nothing but an event log.

## 16. How Codex connects the equipped Commander
Implement `WorldPorts.commander(playerId)` as a call to the existing equipped-identity resolver and return `{ id, attackBonus, defenseBonus, genesisProfileId }`. No second identity store. Standing orders reference `commanderId` only. If Genesis effects are ever activated they enter as **named tactical modifiers** with unique ids (never as edits to attack/defence totals).

## 17. Evidence map (all runnable)
`calc.test.mts` (11: differential vs the real resolver, 4,000 random battles; exact forecast vs 200,000 real resolutions; biome table; each modifier once; commander; buildings; EMP; crystal/morale; siege targeting), `machine.test.mts` (14 incl. the 15-scenario crash matrix), `standingOrders.test.mts` (10), `model.test.mts` (9: catalog, counters, all 65,536 combinations, balance matrix, occupation end-to-end, protection, #1211 replay, ledger), `replay.test.mts` (4), `mining.verify.test.mts` (6), `historical-recalc.mts` (21 real battles), `demo-battle.mts` (full battle), `ai-natural-sim.mts` (natural-world AI).

## 18. Open decisions and known limitations
1. **Commander bonus unit** (flat power vs percentage); the model follows the code (flat, same unit for both sides).
2. **Structures**: v2 counts them once as defence *levels* (turret 3 / shield 5 / fortress 8 per level, ×15 power each), which is much stronger than the 5-power-per-level they also get in v1. This is the owner's "count once" decision applied literally; confirm the intended strength.
3. **Reinforcement dominates** the simulation-only matrix (§9): tune its exchange rate and loss rule before activation.
4. **Land capture**: a won battle today never transfers ownership (both stores). This contract keeps it that way and adds *occupation* as the only territorial consequence. Confirm.
5. **Troops** are not yet a ledger resource (§8).
6. **Facts are read at tick execution time** (§3); run `tick` promptly and transactionally.
7. **Hidden information**: a defender cannot know a later precision strike (it voids a shield): intended counter-play, but the UI should say "shield: bypassed by precision strikes".
8. Tunables live in one place per concern: `POLICY` (ai-civilization.ts), `PROTECTION`/`OCC` (occupation.ts), `ACTIONS` (actions.ts), `DEFAULT_TIMELINE` (machine.ts), `DEFAULT_LIMITS` (standingOrders.ts).
