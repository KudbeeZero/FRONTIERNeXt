# BATTLE SUBPLOT WARFARE — FRONTIER Phase 12

**Scope:** `FRONTIER_AUDIT_OUTPUT/BATTLE_COMMAND_LAB/`
**Classification:** SIMULATED prototype. Subplot architecture references `shared/subplotArchitecture.ts` (catalog_only) but consumes no live state. No NFT ownership is transferred.

---

## 1. Center-plus-eight subplot model (SIMULATED)

Each territory is a 3×3 grid: one center (Headquarters) plus eight perimeter subplots.

| Position | Facility | Role | Tactical function |
|----------|----------|------|-------------------|
| center | Headquarters | command | Command center; losing it cripples coordination |
| north | Power Generators | infrastructure | Powers shields and turrets |
| northeast | Research Laboratories | intel | Technology and commander XP source |
| east | Warehouses | logistics | Storage capacity; damage caps reserves |
| southeast | Transportation | logistics | Reinforcement speed and range |
| south | Defensive Installations | defense | Turrets, shields, fortifications |
| southwest | Mining Facilities | production | Generates iron/fuel/crystal |
| west | Mining Facilities | production | Generates iron/fuel/crystal |
| northwest | Mining Facilities | production | Generates iron/fuel/crystal |

## 2. Subplot adjacency (tactical relationships)

```
        north     northeast
 northwest   center    east
        west          southeast
        southwest     south
```

Center is adjacent to all eight perimeter subplots. Perimeter subplots are adjacent to center and their two neighbors.

## 3. Facility effects (deterministic, simulated)

| Facility disabled/damaged | Tactical consequence |
|---------------------------|----------------------|
| Power Generators | Shield multiplier drops (50% at 0 HP → 100% at 100 HP); turrets weaken |
| Warehouses | Storage capacity multiplier drops (40% at 0 HP → 60% at 100 HP); pillage cap reduced |
| Transportation | Reinforcement multiplier drops (60% at 0 HP → 40% at 100 HP); reserves arrive slower |
| Defensive Installations | Perimeter bonus lost; flanking routes opened |
| Mining Facilities | Resource income reduced for the occupation window |
| Research Laboratories | Commander XP gain reduced |
| Headquarters | Territory captured/lost; command and control disrupted |

## 4. Cross-subplot tactical examples (PROPOSED logic)

- Disabling power temporarily reduces shield capability → `shieldMultiplier = 0.5 + (hp/100)*0.5`
- Damaging a warehouse reduces available storage capacity → `storageCapacityMultiplier = 0.4 + (hp/100)*0.6`
- Holding defensive perimeter subplots protects the center → `perimeterBonus = 1 + heldCount*0.1` (center counts double)
- Securing supply infrastructure improves reinforcement → `reinforcementMultiplier = 0.6 + (hp/100)*0.4`

## 5. Temporary occupation vs ownership (BOUNDARY)

| Aspect | Temporary occupation (simulated) | NFT ownership |
|--------|----------------------------------|---------------|
| Duration | Limited window (battle + occupation timer) | Permanent |
| Underlying plot NFT | Not transferred | Unchanged |
| Resource extraction | Attacker pillages during window | Owner retains |
| Defense | Defender can liberate | N/A |
| Liberation | Supported (counter-battle) | N/A |
| Repairs | Supported (restore subplot HP) | N/A |

**Ownership boundaries respected:** Prototype never transfers underlying NFT ownership. Temporary occupation is tracked separately as a battle effect with a timer, liberation, repairs, and recovery.

## 6. Subplot targeting options (PROPOSED)

- Headquarters — capture/liberate the territory
- Mining facilities — raid resources, reduce income
- Power generators — degrade shields/turrets
- Research laboratories — reduce commander XP
- Warehouses — cap storage, reduce pillage
- Defensive installations — open perimeter, reduce defense
- Transportation infrastructure — slow reinforcements

## 7. Classification

| Element | Classification |
|---------|----------------|
| `shared/subplotArchitecture.ts` catalog | EXISTING (catalog_only, not consumed) |
| Center-plus-eight grid model | SIMULATED |
| Subplot effects math | SIMULATED |
| Temporary occupation / liberation / repairs | PROPOSED |
| NFT ownership transfer | UNAVAILABLE (explicitly excluded) |
