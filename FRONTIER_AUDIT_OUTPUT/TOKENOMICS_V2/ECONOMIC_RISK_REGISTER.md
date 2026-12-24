# Economic Risk Register

| ID | Risk | Severity | Likelihood | Mitigation |
|----|------|----------|------------|------------|
| R1 | Testing mode (50 ASCEND/day) shipped to production | Critical | Medium | Hard gate: ECONOMY_MODE=production required; CI check |
| R2 | AI civilizations unlimited production (2x emission) | High | High | Cap AI parcels at 100; remove emission multiplier |
| R3 | Extreme wealth concentration (Gini 0.93+) | High | High | Land tax >20 parcels; emission decay for large holders |
| R4 | Treasury depletion with no new payers | High | Medium | Scale ops to active players; emergency reserve |
| R5 | Multi-account abuse (free commanders + welcome rewards) | Medium | High | Wallet-based identity; one starter per address |
| R6 | No burn mechanism on-chain (internal only) | Medium | Medium | Implement on-chain ASCEND burn for spent tokens |
| R7 | Marketplace illiquidity (no price discovery) | Medium | Medium | AMM or order book for ASCEND/resources |
| R8 | Free-player disadvantage vs NFT Officers | Medium | High | Free Commander upgrade path via XP/mastery |
| R9 | Land ownership concentration (top 10% = 60%+) | High | High | Subplot cooperative model; anti-monopoly caps |
| R10 | Inactive player parcel squatting | Medium | High | Parcel inactivity decay; reclaim after 30 days |
| R11 | Battle resource drain (military spending) | Low | Medium | Balanced: military players earn less ASCEND |
| R12 | Welcome reward farming (50% chance 10 ASCEND) | Low | Medium | One-time per wallet; remove after beta |
