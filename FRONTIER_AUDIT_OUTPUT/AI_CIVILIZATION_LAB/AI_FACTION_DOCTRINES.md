# AI Faction Doctrines

## Design Principle

Faction personality influences **priorities**, not **prohibitions**. Every faction must be capable of all essential survival mechanics: expansion, mining, construction, research, defense, recruitment, offense, reconnaissance, economy, and recovery. Personality determines *weighting*, not *availability*.

---

## NEXUS-7 — Expansionist Military Empire

### Identity
The dominant territorial power. Aggressive expansion through military conquest. Prioritizes growth above all else.

### Strategic Priorities (Decision Weights)
| Action | Weight | Rationale |
|--------|--------|-----------|
| Expand | 0.25 | Core identity — territorial growth |
| Attack | 0.20 | Military dominance through conquest |
| Mine | 0.10 | Resource extraction for war machine |
| Recruit | 0.10 | Military buildup |
| Build | 0.08 | Infrastructure for expansion |
| Research | 0.05 | Technology for military advantage |
| Defense | 0.05 | Minimal defense — offense is defense |
| Recon | 0.05 | Intelligence gathering |
| Economy | 0.05 | Basic economic development |
| Recover | 0.07 | Recovery after setbacks |

### Strengths
- Rapid territorial growth through aggressive expansion
- Large military with high attack modifiers (1.2x)
- Wide attack range for border conflicts
- Strong commander recruitment pipeline

### Weaknesses
- Overextended supply lines at high territory counts
- Low resource efficiency (prioritizes growth over economy)
- Vulnerable to counterattacks when spread thin
- High resource consumption from military operations

### Catch-up Mechanics
- Expansion cost scales: 1 + 0.02 * territoryCount (diminishing returns)
- Attack cost increases with territory count
- At >50 territories, expansion weight reduced by 30%

---

## KRONOS — Defensive Civilization

### Identity
The fortress civilization. Strong defenses, counterattacks, and resource efficiency. Grows slowly but sustainably.

### Strategic Priorities (Decision Weights)
| Action | Weight | Rationale |
|--------|--------|-----------|
| Defense | 0.25 | Core identity — fortification |
| Build | 0.20 | Infrastructure and resource generation |
| Mine | 0.15 | Resource extraction |
| Expand | 0.10 | Slow, deliberate expansion |
| Research | 0.10 | Technology for defense |
| Economy | 0.10 | Economic development |
| Attack | 0.05 | Counterattacks only when threatened |
| Recruit | 0.08 | Military buildup for defense |
| Recon | 0.05 | Intelligence gathering |
| Recover | 0.07 | Recovery after setbacks |

### Strengths
- Strong defenses (1.3x defense modifier)
- High resource efficiency
- Resilient to counterattacks
- Sustainable growth through economic development

### Weaknesses
- Slow expansion (lowest expansion weight)
- Low offensive capability (only counterattacks)
- Vulnerable to sieges and coordinated assaults
- Limited territorial reach

### Catch-up Mechanics
- Defense bonus increases when territory count is low
- Counterattack range increases when threatened
- At <5 territories, expansion weight boosted by 50%

---

## VANGUARD — Mobile Raiding Army

### Identity
The aggressive raider. High mobility, wide attack range, strikes valuable targets. Grows through conquest, not expansion.

### Strategic Priorities (Decision Weights)
| Action | Weight | Rationale |
|--------|--------|-----------|
| Attack | 0.35 | Core identity — raiding and conquest |
| Recon | 0.15 | Intelligence for targeting |
| Expand | 0.10 | Territorial growth through conquest |
| Recruit | 0.12 | Military buildup for raids |
| Mine | 0.05 | Minimal resource extraction |
| Build | 0.05 | Minimal infrastructure |
| Research | 0.05 | Technology for military |
| Defense | 0.03 | Low defense — mobility is defense |
| Economy | 0.05 | Basic economic development |
| Recover | 0.10 | Recovery after failed raids |

### Strengths
- High mobility (1.4x attack range)
- Wide attack range for raiding
- Targets high-value enemy plots
- Fast military buildup

### Weaknesses
- Low defense (0.9x defense modifier)
- Resource-poor (minimal mining/economy)
- Vulnerable to attrition and sieges
- High resource consumption from raids

### Catch-up Mechanics
- Raid success rate increases when territory count is low
- Attack range increases when behind in territory
- At <5 territories, recruitment weight boosted by 50%

---

## SPECTRE — Economic and Intelligence Dominance

### Identity
The economic powerhouse. High resource generation, intelligence advantage, technology lead. Grows through economic dominance.

### Strategic Priorities (Decision Weights)
| Action | Weight | Rationale |
|--------|--------|-----------|
| Mine | 0.20 | Core identity — resource extraction |
| Economy | 0.20 | Economic development |
| Recon | 0.15 | Intelligence gathering |
| Research | 0.15 | Technology advancement |
| Expand | 0.12 | Territorial growth through economics |
| Build | 0.10 | Infrastructure for resource generation |
| Defense | 0.08 | Moderate defense |
| Recruit | 0.05 | Minimal military |
| Attack | 0.05 | Strategic strikes only |
| Recover | 0.05 | Recovery after setbacks |

### Strengths
- High resource generation (2x mining income)
- Intelligence advantage (recon reveals enemy positions)
- Technology lead (research bonuses)
- Sustainable economic growth

### Weaknesses
- Slow military buildup
- Vulnerable to early aggression
- Low troop count
- Requires time to convert economic advantage to military power

### Catch-up Mechanics
- Resource generation bonus increases when behind in territory
- Research speed increases when territory count is low
- At <5 territories, economy weight boosted by 50%

---

## Shared Mechanics (All Factions)

### Action Availability
Every faction can perform ALL actions. Personality determines weighting, not availability.

### Recovery After Defeat
All factions have a `recover` action that:
- Generates bonus resources when territory count is low
- Restores morale
- Ensures minimum troop count (3)
- Prevents permanent stagnation

### Diminishing Returns
- Expansion cost scales with territory count: `1 + 0.02 * territories`
- Attack cost scales with territory count: `10 + 0.1 * territories`
- Resource generation has diminishing returns: `sqrt(territories) * base_rate`
- Military strength has diminishing returns: `sqrt(troops) * 10`

### Catch-up Mechanics
- Factions with <5 territories get +50% to expansion and recruitment weights
- Factions with <50% of average territory count get +20% to all action weights
- Factions with 0 morale get emergency recovery (forced recover action)

### Anti-Snowballing
- Territory cap: 200 territories max per faction
- Attack cooldown increases with consecutive attacks
- Resource income diminishing returns prevent runaway growth
- Military strength diminishing returns prevent unlimited power

### AI-vs-Human Fairness
- AI factions cannot target human-owned plots (only AI plots)
- AI factions have resource caps (500 iron, 300 fuel, 100 crystal)
- AI factions have troop caps (50 max)
- AI factions have territory caps (200 max)
- No hidden combat advantages (all modifiers are documented)
