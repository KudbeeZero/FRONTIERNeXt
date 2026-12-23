# AI Integration Roadmap

## Phase 1: Fix Critical Bugs (Week 1)

### 1.1 Remove Expansion Restriction
- **File:** `artifacts/frontier-al/server/storage/ai-engine.ts`
- **Change:** Remove `if (behavior === 'expansionist' || behavior === 'economic')` guard from `tryExpand()`
- **Impact:** All factions can now expand territorially
- **Test:** Verify all 4 factions expand in 100-turn simulation

### 1.2 Add Error Logging to AI Actions
- **File:** `artifacts/frontier-al/server/storage/ai-engine.ts`
- **Change:** Replace empty `catch (e) {}` with `console.warn("[AI]", faction, "action failed:", e.message)`
- **Impact:** Failed actions are visible for debugging
- **Test:** Verify error logs appear when actions fail

### 1.3 Add Recovery Action
- **File:** `artifacts/frontier-al/server/storage/ai-engine.ts`
- **Change:** Add `recover` action that generates resources when territory count is low
- **Impact:** Prevents permanent stagnation
- **Test:** Verify factions recover from 1 territory

## Phase 2: Balance Adjustments (Week 2)

### 2.1 Diminishing Returns
- **Expansion cost:** `1 + 0.02 * territoryCount`
- **Attack cost:** `10 + 0.1 * territoryCount`
- **Resource income:** `sqrt(territoryCount) * 0.5`
- **Military strength:** `sqrt(troops) * 10 + commanders * 5 + researchLevel * 2`

### 2.2 Catch-up Mechanics
- Factions with <5 territories: +50% expansion/recruit weights
- Factions with <50% of average territory: +20% all weights
- Factions with 0 morale: forced recover action

### 2.3 Resource Caps
- Iron: 500, Fuel: 300, Crystal: 100
- Troops: 50, Territories: 200

### 2.4 Attack Cooldown Scaling
- Base: 60s
- +10s per consecutive attack
- Global cap: 12 concurrent battles

## Phase 3: Commander Integration (Week 3)

### 3.1 AI Commander Recruitment
- Recruit commander every 5 troops (max 4 per faction)
- Specialization based on faction doctrine
- Commander buffs applied to military strength

### 3.2 Commander XP and Progression
- XP from battles, expansion, research
- Level up every 100 XP
- Max level 10

### 3.3 Commander Loss
- 5% chance per battle in commander's territory
- Replacement after 10 turns
- Morale penalty on loss

## Phase 4: Advanced Mechanics (Week 4)

### 4.1 Diplomacy System
- Faction relationships (-100 to +100)
- Alliance formation between friendly factions
- Coordinated attacks on common enemies

### 4.2 Intelligence System
- Recon reveals enemy troop counts and resources
- SPECTRE gets +15% recon range
- Intelligence affects targeting decisions

### 4.3 Technology Tree
- Research unlocks new capabilities
- Faction-specific tech paths
- Technology affects combat and economy

### 4.4 Seasonal Events
- Resource booms and busts
- Natural disasters
- Migration events

## Phase 5: Testing and Validation (Week 5)

### 5.1 Simulation Testing
- 1000-turn simulations with multiple seeds
- Balance validation against targets
- No faction elimination or domination

### 5.2 Integration Testing
- AI vs human player fairness
- Multiplayer compatibility
- Performance under load

### 5.3 A/B Testing
- Old AI vs new AI comparison
- Player satisfaction metrics
- Win rate balance

## Migration Checklist

- [ ] Backup current ai-engine.ts
- [ ] Apply Phase 1 fixes
- [ ] Run 100-turn simulation
- [ ] Apply Phase 2 balance
- [ ] Run 1000-turn simulation
- [ ] Apply Phase 3 commanders
- [ ] Run full test suite
- [ ] Deploy to staging
- [ ] Monitor for 48 hours
- [ ] Deploy to production

## Risk Assessment

| Risk | Probability | Impact | Mitigation |
|------|------------|--------|------------|
| AI still stagnates | Low | High | Extensive simulation testing |
| Balance too aggressive | Medium | Medium | Gradual rollout with monitoring |
| Performance regression | Low | Medium | Profile before/after |
| Player complaints | Medium | Low | Clear communication of changes |
| Commander bugs | Medium | Medium | Isolated testing of commander logic |

## Success Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| Faction territory share | 15-35% each | Simulation results |
| Battle win rate | 40-60% | Combat logs |
| No faction elimination | 0 eliminations | 1000-turn sim |
| No faction domination | <60% max | 1000-turn sim |
| Player satisfaction | >80% | Survey |
| AI response time | <100ms | Performance monitor |
