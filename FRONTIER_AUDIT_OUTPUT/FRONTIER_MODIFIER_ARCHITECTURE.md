# Frontier modifier architecture — proposal (Claude, read-only, 2026-12-22)

Evidence: `FRONTIER_GAMEPLAY_TRUTH_MATRIX.csv` (38 mechanics, audited on `main` `c1dae3d`). This is a design, not an implementation; no application code was changed.

## Problems this design removes
1. **Debuffs are written into stored stats** and "restored" later (sabotage into `yieldMultiplier`, EMP into `defenseLevel`). Restores are not inverses, so players permanently lose or gain stats (M09, M10).
2. **Formulas are duplicated and have drifted.** Mining yield lives in `db.ts:818` and `mem.ts:371`; the battle forecast (`client/src/lib/battlePlanner.ts:273`, `CommanderPanel.tsx:238-240`) re-implements the server with a different biome table and no improvements (M15, M16); the plot card invents its own yields (M01).
3. **Effects are baked into stored totals at build time** (Data Centre adds `0.05×level` at every level-up, M04; turret/shield/fortress add to `defenseLevel` and are counted again by the resolver, M14), so nobody can tell from the data why a number is what it is.
4. **Advertised effects with no calculation** (M06, M07, M22, M25–M29, M34, M36).

## Principle
Stored state holds **facts** (what is built, at what level, which timers are running, what the player owns). Every number a player sees or receives is **derived** by one pure function from those facts plus the clock. Nothing derived is stored, except as a cache that can be recomputed.

## One shared module: `shared/modifiers/`
Pure, deterministic, no database or clock reads (time is passed in). Imported by the server (authoritative), the client (previews), the War Room forecast, the Commander intelligence answers and the MCP tools. Same pattern that already works for territory buildings (`shared/territory.ts`, 27 tests, M32).

```ts
type Modifier = {
  id: string;            // "satellite", "data_centre:L2", "sabotage", "biome:mountain"
  source: "biome" | "upgrade" | "facility" | "satellite" | "event" | "debuff" | "commander" | "faction" | "subplot";
  stat: "yield.iron" | "yield.fuel" | "yield.crystal" | "yield.all" | "attack" | "defence" | "cooldownMs" | "capacity";
  op: "add" | "mul";     // add applies before mul within a stage
  value: number;
  stage: number;         // fixed stacking order (below)
  expiresAt?: number;
  label: string;         // player-facing text, generated from the same values
};
type Breakdown = { base: number; steps: { id: string; label: string; before: number; after: number }[]; capped?: { at: number; by: string }; total: number };

collectYieldModifiers(plotFacts, playerFacts, worldFacts, now): Modifier[]
collectCombatModifiers(attackFacts, targetFacts, now): { attack: Modifier[]; defence: Modifier[] }
apply(base: number, mods: Modifier[], cap?: Cap): Breakdown   // the only place stacking happens
mineYield(...): { iron: Breakdown; fuel: Breakdown; crystal: Breakdown }
battlePowers(...): { attack: Breakdown; defence: Breakdown }
```

### Fixed stacking order (yield)
| Stage | What | Op |
|---|---|---|
| 1 | Base yield × biome × richness | mul |
| 2 | Permanent plot investment: yield upgrades, Data Centre (by **current level**, not history) | add into one "investment" multiplier, then cap |
| 3 | Ownership/structure: subplot share, full control, faction archetype bonus, power penalty | mul |
| 4 | Temporary world effects: satellite, orbital burst/hazard | mul |
| 5 | Hostile effects: sabotage (only the strongest active one), influence | mul |
| 6 | Global cap on the product, then **one** rounding step | floor or carry-over |

Combat uses the same shape: base power → commander/faction → improvements (counted once) → biome → radar/morale/EMP/hazard → random factor.

### Rounding
Floor once, at the end. Optionally carry the fractional remainder on the plot (`yieldRemainder`) so low-richness plots are not robbed every action (balance A: a 1.2 crystal yield floors to 1 every time).

### Timed effects without restores
Sabotage, EMP and orbital effects become rows `{ plotId, kind, magnitude, startsAt, expiresAt }` (or the existing `*_debuff_until` columns used **only** as timers). The calculation applies them while `now < expiresAt`. No cleanup job edits stats; the cleanup only deletes expired rows. Repeat applications refresh the timer or take the maximum, never multiply.

### Transparency for players
Every yield and battle result carries its `Breakdown`. The plot card, mining toast, battle report and War Room forecast render the same list, e.g.:

```
Iron per mine: 20 base
  × 2.0 mountain            → 40
  × 0.72 richness 72        → 28.8
  × 1.20 investment (+1 upgrade) → 34.6
  × 1.25 satellite (52 min left) → 43.2
  × 0.50 sabotaged by RAVEN (18 min left) → 21.6
  = 21 iron
```

The battle report already logs phases (`resolve.ts` `log`); this extends it to the forecast so "why did I lose" is answerable before and after the fight.

### Server authority
- The server computes and returns `Breakdown`; mutations use the server result only. Clients never send yields or powers.
- Client previews call the same functions with the public facts they already receive; anything the client cannot see (e.g. a rival's hidden effects) is shown as "unknown" rather than guessed.
- A parity test runs the shared function and the server route on the same fixtures; CI fails on drift.

## Migration (one mechanic per PR, each behind a failing-first test)
1. Extract `mineYield` into `shared/modifiers` with today's exact behaviour; server `db.ts`/`mem.ts` call it (no behaviour change; snapshot tests on balance A).
2. Move sabotage and EMP to calculation-time timers; one-off data repair for plots already damaged (owner decision: restore from upgrade history or leave).
3. Fix Data Centre to level-based contribution; cap investment (owner sets the cap).
4. Replace the client battle forecast with `battlePowers` (fixes M15/M16); decide the turret double count (M14).
5. Wire each dormant/display-only modifier only after its balance scenario is approved: orbital burst/hazard, archetype faction bonus, power penalty, subplot full control, Extraction Complex branches, Commander defence.
6. Plot card, mining toast and battle report render `Breakdown`.

Each step keeps `mem.ts` and `db.ts` behaviourally identical (they must not be unified, per project rules); both call the shared functions.
