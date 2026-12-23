# Commander Genesis gameplay impact preview

**Status:** isolated design simulation only. It does not change game rules or enable Commander bonuses.

## Model

`gameplay_impact_preview.mjs` compares the five approved V2 DNA example profiles under one shared baseline. It imports those profiles from the existing Phase 10 model, uses the Genesis engine's normalized weighted-trait curve, and sets every neutral efficiency index to 100. The curve caps each proposed domain effect at ±800 basis points. The checked-in output is `gameplay_impact_fixtures.json`.

The weights below are design hypotheses. An index is a relative comparison signal; it is not a percent chance, production amount, cost, build time, battle stat, reward, or promise of player impact. The existing gameplay formula remains authoritative.

| Proposed domain | Trait weights | Current integration point / boundary |
|---|---|---|
| Mining efficiency | ENG 2, LOG 2, RES 1 | `server/storage/db.ts:790-840` (`mineResources`). Any future preview must preserve biome, richness, influence, yield multiplier, satellite, rounding, capacity, cooldown, and rare-mineral rules. |
| Construction | ENG 2, LOG 2, ADP 1 | `shared/territory.ts:139-164` (`costOf`) and the construction state transitions. Future design must choose which construction outcome DNA previews; this fixture does not change costs or timers. |
| Terraforming | ENG 1, ADP 2, RES 1 | `server/storage/db.ts:2885-2932` (`terraformParcel`). No terrain or yield mutation is run by this simulation. |
| Resource logistics | LOG 2, INT 1, ADP 1 | `shared/territory.ts:87-112` (per-resource capacity, power, and production) plus `db.ts:978-1018` (`collectAll`). The preview does not add transport or storage rules. |
| Defense | TAC 2, LDR 1, RES 1 | Existing defensive state and battle snapshot paths. Combat behavior is out of scope; no defense number is modified. |
| Offensive strategy | AGG 2, TAC 1, INT 1 | `shared/schema.ts:631` defines base Iron/Fuel attack cost; battle resolution remains untouched. The index is not damage or attack success. |
| Intelligence | INT 2, TAC 1, ADP 1 | Commander briefing and Terminal read paths. No private information, new reconnaissance capability, or rival DNA is exposed. |
| Diplomacy | DIP 2, LDR 1, INT 1 | No Commander diplomacy modifier is implemented. Faction and trade outcomes need an approved policy before integration. |
| Faction participation | LOY 2, DIP 1, LDR 1 | No faction standing or participation bonus is implemented. Membership, rewards, and token economics stay unchanged. |
| Subplot management | ENG 1, LOG 1, LDR 1, ADP 1 | Existing subplot state and purchase paths around `db.ts:2490-2620`. The preview does not change ownership, listing, royalty, or combat rules. |

## Resulting efficiency indices

All entries compare the same index-100 baseline. Positive and negative values are bounded examples from the approved profiles and proposed weights; they are not active game modifiers.

| Domain | Sentinel | Phantom | Reaper | Architect | Diplomat |
|---|---:|---:|---:|---:|---:|
| Mining efficiency | 99.83 | 98.59 | 99.15 | 102.27 | 98.03 |
| Construction | 100.23 | 99.41 | 99.15 | 103.03 | 98.56 |
| Terraforming | 98.65 | 100.63 | 100.71 | 100.00 | 98.79 |
| Resource logistics | 100.29 | 100.63 | 99.29 | 102.56 | 99.84 |
| Defense | 101.09 | 101.19 | 101.69 | 97.99 | 98.66 |
| Offensive strategy | 99.45 | 102.32 | 102.21 | 98.42 | 98.54 |
| Intelligence | 100.26 | 102.95 | 100.32 | 100.98 | 100.42 |
| Diplomacy | 99.69 | 98.98 | 98.31 | 99.61 | 103.11 |
| Faction participation | 101.33 | 97.64 | 98.00 | 100.00 | 102.95 |
| Subplot management | 100.78 | 99.61 | 99.65 | 101.54 | 99.77 |

The proposed weights create small, bounded strengths and tradeoffs: Architect trends toward construction and logistics with a defense tradeoff; Reaper trends toward offense and defense with lower diplomacy; Diplomat trends toward diplomacy and faction participation with lower mining/construction. These are only directional examples. No win-rate, economy, or progression balance has been established.

## Dependencies before implementation

1. Keep the five DNA archetypes independent from the existing three combat tiers.
2. Keep one server-authoritative DNA engine and server-only generation seed; the public profile must not contain the seed.
3. Store original DNA and generation version separately from any future evolved DNA.
4. Decide separately whether any preview is purely descriptive or maps to one precise live formula. Combat, economy, ownership, rewards, and chain changes require their own approval and tests.
5. Test identical seeded scenarios, zero modifiers, both modifier caps, resource caps, and equal-power outcomes before proposing live tuning.

The current Genesis acceptance suite verifies deterministic DNA math and bounded indices. It does **not** verify actual application effects, persistence, server authorization, or balance fairness.
