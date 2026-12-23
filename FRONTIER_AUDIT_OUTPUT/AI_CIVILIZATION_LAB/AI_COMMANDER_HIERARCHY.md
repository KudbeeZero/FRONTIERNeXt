# AI Commander Hierarchy

## Overview

Commanders are specialized AI units that provide buffs and strategic capabilities to factions. While human players are required to have commanders for certain actions, AI factions are exempt — but AI commanders still exist and provide benefits.

## Commander Ranks

| Rank | Role | Buff | Unlock Condition |
|------|------|------|------------------|
| Supreme | Overall faction command | +10% military strength, +5% resource generation | Always (1 per faction) |
| Regional | Regional operations | +5% attack power, +5% defense in region | 5 troops recruited |
| Territorial | Territory management | +10% resource generation in territory, +5% defense | 10 troops recruited |
| Specialist | Special operations | +15% attack power, +10% recon range | 15 troops recruited |

## Commander Specializations

| Specialization | Effect | Best For |
|---------------|--------|----------|
| Offense | +10% attack power, -5% defense | NEXUS-7, VANGUARD |
| Defense | +10% defense, -5% attack | KRONOS |
| Recon | +15% recon range, +5% attack accuracy | SPECTRE |
| Logistics | +10% resource generation, +5% territory income | SPECTRE, KRONOS |
| Command | +5% all stats | All factions (Supreme) |

## Commander Progression

- Commanders gain XP from battles, expansion, and research
- Level up every 100 XP
- Each level: +2% to specialization buff, +1 to troop capacity
- Max level: 10
- Promotion: Regional → Territorial → Specialist at 50/100/150 XP

## AI Commander Exemption

**Current state:** AI factions are exempt from commander requirements. This means:
- AI can expand without a commander
- AI can attack without a commander
- AI can mine without a commander
- AI can build without a commander

**Proposed change:** AI factions should still USE commanders for buffs, but not be BLOCKED by their absence. This gives AI a strategic advantage (commander buffs) without giving them an unfair advantage (no commander requirement).

## Commander Deployment

- Each commander is assigned to a territory
- Commander buffs apply to that territory and adjacent territories
- Supreme commander buffs apply faction-wide
- Commanders can be redeployed (1 turn cooldown)
- Commanders gain XP from:
  - Battles in their territory: +10 XP
  - Expansion from their territory: +5 XP
  - Mining in their territory: +2 XP
  - Research while deployed: +3 XP

## Commander Loss

- Commanders can be lost in battle (5% chance per battle in their territory)
- Lost commanders are replaced after 10 turns
- Replacement commander starts at level 1
- Loss reduces faction morale by 10

## AI Commander Strategy

| Faction | Commander Priority | Specialization Focus |
|---------|-------------------|---------------------|
| NEXUS-7 | High (military) | Offense, Command |
| KRONOS | Medium (defense) | Defense, Logistics |
| VANGUARD | High (raiding) | Offense, Recon |
| SPECTRE | Low (economy) | Recon, Logistics |

## Integration with Existing System

- AI commanders use the same `commanders` array as human players
- AI commander XP is tracked separately from human commander XP
- AI commander buffs are applied in the same calculation as human commander buffs
- No changes needed to the commander data model
- Changes needed: AI commander recruitment logic, XP gain, deployment, loss
