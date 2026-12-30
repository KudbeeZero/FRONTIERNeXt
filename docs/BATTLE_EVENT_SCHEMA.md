# Battle events

**Now: `frontier-replay/1`** (`shared/battleReplay.ts`). Built from kept records. Each event: `seq`, `at` (ms after launch), `kind`, `basis`, `side`, `text`, `power?`.
`basis` says what it rests on: `launch`, `rules`, `settled`, `recorded`. The archive carries its rules' name and a SHA-256 of its content.

**Experiment: `battle-rules/2-experiment.1`** (`server/research/battleV2/engine.ts`).

| Field | Meaning |
|---|---|
| `seq`, `tick` | order; step of 5 seconds |
| `phase` | deployment, approach, recon, detection, defence, weapons, positioning, breach, retreat, resolution |
| `kind` | wing_launched, conditions, scouted, detected, fire, shield_hit, shield_down, armor_hit, wing_lost, work_lost, order, retreat, outcome |
| `side`, `to` | who it concerns; who may see it: `all`, `attacker`, `defender` |
| `n`, `text` | whole numbers; plain words. Never an id or an address |

| Viewer | V1 replay | V2 experiment |
|---|---|---|
| Attacker, defender | both forces, own preparations | common events and their own scouting and orders |
| Spectator | who, where, strength, result | common events without numbers |

Changes: a new `kind` is added, never re-used. A reader skips kinds it does not know. A changed meaning needs a new format name.
A record = launch + orders + events + checkpoints + end. Launch and orders alone give the rest back, which is how `verify` finds changes.
