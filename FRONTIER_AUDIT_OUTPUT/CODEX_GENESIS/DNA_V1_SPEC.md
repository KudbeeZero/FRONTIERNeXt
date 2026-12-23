# Commander DNA v1 — corrected math specification

Status: independent proposal and executable math validation. It is not wired into FRONTIER-AL and has no gameplay effect.

## Canonical traits and budget

Trait order is stable and part of the v1 serialization contract:

| ID | Trait |
|---|---|
| INT | Intelligence |
| LDR | Leadership |
| AGG | Aggression |
| LOY | Loyalty |
| ADP | Adaptability |
| ENG | Engineering |
| LOG | Logistics |
| DIP | Diplomacy |
| TAC | Tactical Awareness |
| RES | Resilience |

Every v1 DNA vector has exactly ten integer values, each from **10 through 90**, and the values sum to **exactly 500**. The neutral allocation is 50 in each trait. No archetype adds or removes points: it only redistributes them.

The old matrix's `genesis_points=100` on every row is not a per-trait grant; read literally, it suggests 1,000 points. Replace that column with `trait_min`, `trait_max`, and a single profile-level `genesis_budget=500`.

## Five balanced archetypes

Bias order matches the trait order above. Every bias row sums to zero. Example DNA is `50 + bias`.

| Canonical archetype | INT | LDR | AGG | LOY | ADP | ENG | LOG | DIP | TAC | RES | Bias sum | DNA sum |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sentinel (legacy alias: Guardian) | 50 | 62 | 42 | 58 | 46 | 50 | 54 | 42 | 58 | 38 | 0 | 500 |
| Phantom | 60 | 45 | 55 | 40 | 60 | 45 | 45 | 40 | 65 | 45 | 0 | 500 |
| Reaper | 45 | 50 | 65 | 40 | 55 | 45 | 45 | 40 | 60 | 55 | 0 | 500 |
| Architect | 60 | 45 | 35 | 55 | 50 | 65 | 65 | 45 | 45 | 35 | 0 | 500 |
| Diplomat | 58 | 60 | 40 | 60 | 50 | 42 | 45 | 65 | 40 | 40 | 0 | 500 |

The former examples need correction: the Guardian/Sentinel row totals **540**, and the Conqueror/Reaper row totals **460**. These five rows replace the old numerical examples; they are not a promise of gameplay modifiers.

### Naming rule

`sentinel`, `phantom`, `reaper`, `architect`, and `diplomat` are the only v1 archetype IDs. **Guardian** is a legacy/display alias for **Sentinel**, not a sixth archetype. Existing `CommanderAvatar.tier` values remain battle tiers; a tier string must not be interpreted as a DNA archetype. `origin` is display/lore metadata and remains separate from the canonical `archetype` ID.

## Deterministic genesis

`generate_dna(server_seed, archetype)` is a pure v1 function:

1. Server code creates one cryptographically random 32-byte seed at commander creation. A request cannot submit or replace the seed.
2. Canonicalize the archetype once; `Guardian` resolves to `Sentinel`.
3. Start at the archetype's balanced 500-point template.
4. For five disjoint trait pairs, hash the v1 domain separator, seed, archetype ID, and pair index. Each hash selects a direction and a transfer of 0–3 points. A transfer subtracts and adds the same amount, so the total stays 500. Disjoint pairs keep each score within three points of the template.
5. Persist the original vector and generator version. Keep any seed needed for exact replay in server-only storage; never accept it from or return it to a client. Creation is idempotent per commander ID, so retries return the same profile instead of rerolling.

The generator uses SHA-256 and integer operations only. The fixtures in this directory contain public test seeds; they are not production seeds.

## Bounded evolution

Evolution is a zero-sum transfer between traits. The original DNA is immutable; current DNA must continue to total 500 and stay within 10–90. Per trait, no more than two absolute points may move in one month and no more than five absolute points may move in one prestige window. Both the source and destination count against those caps. `apply_monthly_evolution` validates these conditions; a future persistence layer must store and enforce the counters transactionally.

Prestige does not create DNA points. A prestige can unlock a bounded reallocation only. No evolution or prestige behavior is active in the game from this work.

## Bounded diminishing-returns curve (inactive)

For a score `s` in 10–90, define `d = abs(s - 50)` and return the signed DNA-only contribution in basis points:

```text
sign(s - 50) * round_half_up(2400 * d / (d + 80)) bp
```

This is monotone and genuinely concave as distance from 50 grows. It is exactly zero at 50 and capped at **−800 to +800 bp (−8% to +8%)** at the legal endpoints. The 10-point increments on the positive side are +267, +213, +175, and +145 bp, so each extra 10 points gives less than the previous 10.

| Score | DNA-only modifier |
|---:|---:|
| 10 | −8.00% |
| 20 | −6.55% |
| 30 | −4.80% |
| 40 | −2.67% |
| 50 | 0.00% |
| 60 | +2.67% |
| 70 | +4.80% |
| 80 | +6.55% |
| 90 | +8.00% |

If a future effect uses several traits, combine their declared contributions as one normalized weighted average and clamp the DNA-only result to ±800 bp. Do not multiply several DNA modifiers together. How that single DNA delta interacts with existing buildings, biome, economy, or combat rules is a separate reviewed design decision.

The previous linear formula `1 + (trait - 50) * 0.002` is not diminishing. Its actual endpoints are 0.92 and 1.08 (±8%), despite the old prose claiming 0.90 and 1.10 (±10%). The old scenario calculations are retired pending gameplay-specific approval and tests.

## Acceptance criteria

- Every archetype bias sums to zero and every base example totals exactly 500.
- Same v1 seed and canonical archetype produce byte-identical DNA; a client cannot supply or rotate production seeds.
- Generated DNA stays in 10–90, totals 500, and stays within ±3 of its archetype template.
- Evolution preserves the budget and enforces both trait movement caps.
- Trait modifier is symmetric, monotone, diminishing, and bounded to ±800 bp; combining traits cannot exceed that DNA-only bound.
- All outputs are stored with a schema/generator version; future algorithm changes use a new version.
- No combat, mining, building, trade, ASCEND, or economy function reads the modifier in this proposal.

## Reproduction

From this directory:

```powershell
python simulate.py
python -m unittest -v test_genesis_math.py
```

The simulation is deterministic, standard-library-only, local, and does not write player/game state.
