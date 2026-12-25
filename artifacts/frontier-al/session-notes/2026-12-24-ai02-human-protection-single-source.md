# 2026-12-24 — AI-02 step 1: one source of truth for human protection

## Why
Human protection existed twice: the engine's own rules (`server/engine/ai/humanProtection.ts`, behind `AI_HUMAN_PROTECTION`, off by default) and the constitution (`shared/aiGovernance.ts`, judged by the AI-01 shadow). Two rule sets drift. Decision 10 (2026-12-25): the constitution is the only one.

## What changed
- `server/engine/ai/humanProtection.ts` is now a thin selector with no thresholds of its own: `judgeHumanTarget(input)` runs `authorizeAttack` and keeps only its human-protection rules (AFFILIATED_TARGET, LAST_PLOT, HUMAN_COOLDOWN, LOSS_RECOVERY, NEW_PLAYER_SHIELD, OFFLINE_TARGET, PILE_ON). It does NOT enforce ATTACKER_COOLDOWN, the in-flight caps, CANNOT_AFFORD, OFFICER_UNAVAILABLE or DUPLICATE_ACTION (AI-01 and AI-03). The engine has no subplot path; unchanged.
- `ai-engine.ts`: with `AI_HUMAN_PROTECTION=true` the per-tick loader reads the facts the constitution needs (faction membership now, first and latest activity, battles against each human), and `humanShieldAllows` builds the input with the shadow's own `buildAttackInput` and asks `judgeHumanTarget`. Fails closed (no attack on a human that tick) if the facts cannot be read, as before. After a launch the in-tick record is updated so a second faction does not pile on. Flag off: the loader returns before any query; nothing else runs.
- `humanShieldSummary()` now counts every failing constitution rule (it used the old shield names).
- Not changed: `ai-governance-shadow.ts`, `shared/aiGovernance.ts`, `deployAttack`, any route, any migration, any funds code.

## Parity table (real engine, real Postgres; `ai-human-protection.db.spec.ts`)
Each row is a fixture. "Constitution" is recomputed in the spec from the shadow's facts, so it cannot drift from the rules.

| # | Fixture | Old engine rule | Constitution rule | Engine before | Engine now (flag on) |
|---|---|---|---|---|---|
| 1 | established, active, 3 plots | none | none | attack | attack |
| 2 | newcomer definition: first seen 30 h ago, 4 plots, never attacked | newcomer: under 24 h AND at most 3 plots AND never attacked | NEW_PLAYER_SHIELD: under 48 h, any plots, any history | attack | **refuse** |
| 3 | offline target: no activity for 3 h | none | OFFLINE_TARGET (10 min) | attack | **refuse** |
| 4 | same faction: the human joined VANGUARD | none | AFFILIATED_TARGET | attack | **refuse** |
| 5 | retaliation: 2 h-old newcomer who attacked VANGUARD 30 min ago | exception lifts the newcomer shield for that faction | none (no exception) | attack | **refuse** (NEW_PLAYER_SHIELD) |
| 6 | retaliation + one plot | exception lifts last-plot | LAST_PLOT | attack | **refuse** |
| 7 | retaliation + lost a defence 40 min ago | exception lifts loss recovery | LOSS_RECOVERY (60 min) | attack | **refuse** |
| 8 | KRONOS attacked 45 min ago (resolved) | cooldown 30 min: allowed | PILE_ON window 60 min (other factions) | attack | **refuse** |
| 9 | KRONOS battle still pending | pile-on | HUMAN_COOLDOWN + PILE_ON | refuse | refuse |
| 10 | one plot | last plot | LAST_PLOT | refuse | refuse |
| 11 | KRONOS attacked 20 min ago (resolved) | repeat cooldown | HUMAN_COOLDOWN + PILE_ON | refuse | refuse |
| 12 | VANGUARD's own battle still pending after 45 min | pile-on (any pending AI battle) | would ALLOW (30 min cooldown elapsed, own faction is not a pile-on) | refuse | refuse (**stricter engine rule kept**) |

Failing first (`red-run-before-change.log`): 8 failed, 14 passed on the unchanged engine, the 8 being rows 2 to 8 and "a refused human target does not stop the AI fighting another AI faction". After: 22 of 22.

## For the owner (decisions, not made here)
1. **The constitution is stricter than today's engine rules in rows 2 to 8**, so turning `AI_HUMAN_PROTECTION` on now protects more than it did: 48 h new-player shield for any plot count, a 60-minute pile-on window, offline humans, same-faction members.
2. **The retaliation exception is gone.** A human who attacks an AI faction no longer lifts their shields against it (row 5 to 7). If you want the exception back it must be added to `shared/aiGovernance.ts`, not to the engine.
3. **OFFLINE_TARGET is a proxy.** There is no presence column: "online" means an event the player caused in the last 10 minutes (an allow-list of 12 types, `HUMAN_PRESENCE_EVENTS` in `ai-engine.ts`). Found in review and fixed: `weapon_hit` and a held defence's `battle_resolved` are written with the human's id although the human did nothing, so counting every row let another player's strike make an absent human look online. The shadow module's `loadHumanFacts` still counts every row; that is outside this unit and is reported to the lead. A player who is only looking at the map counts as offline. With protection on, the AI can attack only recently active players.
4. **Account age is also a proxy** (first game event), as in the shadow.
5. **Where the constitution is weaker for humans, the engine keeps the stricter rule** — one case: a battle by the attacking faction against the human that is still pending counts as an attack now (row 12), so a stalled battle cannot be followed by another strike. This is applied when the engine builds the facts, not by changing the constitution.
6. **Retired settings:** `AI_HUMAN_COOLDOWN_MIN`, `AI_HUMAN_LOSS_RECOVERY_MIN`, `AI_HUMAN_NEWCOMER_HOURS`, `AI_HUMAN_RETALIATION_HOURS` are ignored (the thresholds are `MILITARY_POLICY`). `ENV_VARS.md` says so.
7. **Default unchanged: `AI_HUMAN_PROTECTION` is still off.** Nothing is switched on for the shared stack.

## Tests
- `server/storage/ai-human-protection.db.spec.ts` (42, real engine on a throwaway Postgres): the 12 parity rows with the flag on, the same 12 with the flag off (the AI strikes in every fixture, as today), no counter moves with the flag off, a refused human target does not stop the AI fighting another AI, and the presence cases (events about an absent human, one case per allowed event type, a long battle's loss recovery). It was 22 tests when first written.
- `server/storage/ai-presence-events.spec.ts` (9, no database): parses every file that writes game events; each written type is in exactly one of the two sets, none is dead, the sets equal the `GameEvent` union, a new writer file fails, and every `ai_action` writer is pinned by method.
- `server/engine/ai/humanProtection.spec.ts` (replaced, pure): each of the 7 rules refuses on its own; the human rules equal the constitution's in order; the other units' rules are not enforced; no retaliation exception; AI targets untouched.
- `ai-engine.spec.ts`: the 38 existing tests plus the human-protection group unchanged except that the fake database answers the new queries.
- Review fixes, failing first (2 of 29 red before, 29 of 29 green after): events about an absent human do not make them look online; a battle that started over 2 h ago and resolved within 60 min still starts LOSS_RECOVERY (the lookback now also reads resolve time). The flag-off test now covers all 12 fixtures.
- Mutants, each caught: OFFLINE_TARGET dropped (4 tests red, including "flag on, offline target"), AFFILIATED_TARGET dropped (3), pending-as-now removed (the stalled-battle row), membership not read (the same-faction row), the in-tick pile-on record removed ("two factions cannot pile onto the same human in one tick"), failing open when facts are unavailable ("fails closed"). One mutant first survived because it removed only half of a redundant pair (`lastAttackedAt` and the attacker list both block a pile-on); the half that does the work is caught.

## Tick cost (flag on vs off)
Disposable restore of the playtest database (25 players, 21,000 parcels, 12,244 events, 464 battles), 60 interleaved turns each, real `runAITurn`: flag off mean 592.8 ms / median 582.8 ms / p95 1,135.5 ms; flag on mean 570.7 / median 550.0 / p95 1,081.0. The difference is inside the noise (the flag-on arm was not slower). The first flag-on turn, which includes the one-off first-seen scan of `game_events`, took 301.5 ms. Limit: in this data no AI attack on a human was evaluated (`humanShieldSummary()` empty), so the per-attack path was timed only in the shape of the per-tick loader; the per-attack work is pure in-memory (`judgeHumanTarget`). The shadow's per-attack lookups (up to 131 ms) are not repeated here: the loader reads every human once per tick.
Evidence: `C:\Users\domin\Downloads\testLM\FRONTIER_EVIDENCE\ai02-human-protection\`.

## Rollback
`AI_HUMAN_PROTECTION` unset (the default) or revert the commit. No data was changed.

## Review follow-ups (same unit)

- **Presence signal.** `HUMAN_PRESENCE_EVENTS` (12 types a human causes by acting, `ai_action` included: `switchCommander` writes it with the player's own id) and `HUMAN_PRESENCE_EXCLUDED` (weapon_hit, battle_resolved, orbital_event, each with a reason) together cover every type in `GameEvent`. `ai-presence-events.spec.ts` scans every writer file and fails on a type in neither set or both, a listed type nobody writes, and a new writer file. Limit: the list is per type, not per writer. Every `ai_action` writer is pinned by method: AI faction id or "system", except `switchCommander` (db.ts and mem.ts).
- **Query cost** (`loadHumanProtection`, same SQL on a disposable restore of the playtest DB; median of 30 runs; synthetic sizes are labelled synthetic; recorded in the PR):
  real data (battles 464, game_events 12,244): humans 0.61 ms, presence 0.84, battles 1.02 (main's old query 1.08), first-seen 3.04 once per human per process, so about 2.5 ms per tick.
  synthetic 100x (100k battles, 500k events): battles 241 ms (main's old query 240 ms), presence 0.66, first-seen 134 once; about 242 ms per tick.
  synthetic 1000x (1M battles, 2M events): battles 1,412 ms (main's old query 1,189 ms), presence 0.99, first-seen 467 once; about 1,414 ms per tick.
  Plans: presence uses a bitmap scan on `game_events_ts_idx`; battles is a sequential scan at every size, as main's old query already was with the flag on.
- **Follow-up, needs owner approval (no migration here; the flag is off).** Index `battles (resolve_ts)` (the existing `(status, resolve_ts)` index serves `status = 'pending'`) and drop the redundant `start_ts` clause only after resolve_ts >= start_ts is enforced: it holds at creation (`profileAdapter.ts:391-392`, the one insert at `db.ts:1775`) but no CHECK enforces it and the dev time-skip (`dev/routes.ts:123`) lowers pending `resolve_ts`. Expected plan: BitmapOr of two bitmap index scans. Optionally `game_events (player_id, ts)` for the once-per-human first-seen scan.
