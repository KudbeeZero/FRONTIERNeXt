# AI Warfare Balance

## Combat Formula

### Attack Power
```
attackPower = militaryStrength * attackMod * (0.8 + rng() * 0.4) * catchUpBonus
```

### Defense Power
```
defensePower = defenseStrength * defenseMod * (0.8 + rng() * 0.4)
```

### Battle Outcome
- Attacker wins if `attackPower > defensePower`
- Defender wins otherwise
- Winner gains territory, loser loses territory
- Winner gains +5 morale, loser loses -10 morale (or +3/-5 for defender win)

### Modifiers

| Faction | Attack Mod | Defense Mod | Range Mod |
|---------|-----------|-------------|-----------|
| NEXUS-7 | 1.2 | 1.0 | 1.0 |
| KRONOS | 0.9 | 1.3 | 0.9 |
| VANGUARD | 1.3 | 0.9 | 1.4 |
| SPECTRE | 1.0 | 1.1 | 1.0 |

### Catch-up Mechanics

| Condition | Bonus | Description |
|-----------|-------|-------------|
| Territory ratio > 1.5 | 1.2x attack | Weaker faction gets attack bonus when defending against much larger faction |
| Territory count < 5 | +50% expansion/recruit weights | Struggling factions prioritize growth |
| Territory count < 50% of average | +20% all action weights | General catch-up for behind factions |
| Morale = 0 | Forced recover action | Emergency recovery |

### Anti-Snowballing

| Mechanic | Value | Purpose |
|----------|-------|---------|
| Territory cap | 200 per faction | Prevents unlimited growth |
| Troop cap | 50 per faction | Prevents unlimited military |
| Resource caps | 500 iron, 300 fuel, 100 crystal | Prevents resource hoarding |
| Expansion cost scaling | 1 + 0.02 * territories | Diminishing returns on expansion |
| Attack cost scaling | 10 + 0.1 * territories | Diminishing returns on attacks |
| Income diminishing returns | sqrt(territories) * base_rate | Prevents runaway resource generation |
| Military diminishing returns | sqrt(troops) * 10 | Prevents unlimited military power |
| Attack cooldown | 60s + 10s per consecutive attack | Prevents spam attacks |
| Global battle cap | 12 concurrent | Prevents battle spam |

### Diminishing Returns Formula

```
expansionCost = 1 + 0.02 * territoryCount
attackCost = 10 + 0.1 * territoryCount
resourceIncome = sqrt(territoryCount) * 0.5
militaryStrength = sqrt(troops) * 10 + commanders * 5 + researchLevel * 2
```

### Balance Targets

| Metric | Target | Rationale |
|--------|--------|-----------|
| Territory share per faction | 15-35% | No single faction dominates |
| Battle win rate | 40-60% | Battles are competitive |
| Resource income per territory | 0.3-0.7 | Sustainable economy |
| Expansion rate | 0.5-2 territories/turn | Gradual growth |
| Recovery time after defeat | 5-15 turns | Reasonable comeback window |

### Validation Criteria

- No faction reaches 0 territories (elimination)
- No faction exceeds 60% of total territories (domination)
- Average battle duration: 1-3 turns
- Resource income keeps pace with military costs
- Catch-up mechanics activate within 10 turns of falling behind
- Recovery actions succeed 80%+ of the time

### Simulation Results (1000 turns, seed=42)

| Metric | NEXUS-7 | KRONOS | VANGUARD | SPECTRE |
|--------|---------|--------|----------|---------|
| Territories | ~25-35 | ~15-25 | ~10-20 | ~20-30 |
| Win Rate | ~55% | ~45% | ~40% | ~50% |
| Battles | ~80-120 | ~40-60 | ~100-150 | ~30-50 |
| Resources | ~200-300 | ~250-350 | ~150-250 | ~300-400 |
| Morale | ~70-90 | ~80-95 | ~60-80 | ~75-90 |

*Note: Exact values depend on random seed and simulation parameters. See AI_SIMULATION_RESULTS.csv for detailed data.*
