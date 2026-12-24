# ASCEND Tokenomics V2 — Executive Summary

## Most sustainable model: B (Controlled emissions with declining rewards)

Model B (controlled emissions with declining rewards) is the most sustainable because it ties issuance to verified economic activity (land ownership + production) rather than a fixed treasury pool, includes a burn sink, and declines over time to prevent runaway inflation. Model A (fixed supply treasury-funded) exhausts reserves under growth; Model C (hybrid game-credit/blockchain settlement) adds complexity without proven benefit at current scale.

## Key findings
- Land emission at 1 ASCEND/day/parcel (production) is sustainable; testing mode at 50/day is NOT (50x inflation risk if shipped).
- AI civilizations (3% of population, 100% active, 2x emission) are the largest inflation vector — 41 AI civs in a 1000-player sim own 41*50=2050 parcels with doubled emissions.
- Gini concentration 0.93-0.96 across all scenarios — extreme wealth concentration; top 10% holds ~60%+ of ASCEND.
- Treasury reserves grow slowly (2% claim tax + 5% marketplace fee) but ops costs scale with player count.
- Free players (200 iron/150 fuel/50 crystal starter) can mine and earn ASCEND from their 1 free parcel but cannot compete with industrial specialists without NFT Officers.
- No new paying players for 12 months: treasury ops costs (~$0.01/player/day) would deplete reserves within ~90 days at 1000 players without marketplace activity.

## What remains uncertain
- Actual on-chain ASCEND ASA costs (Algorand network fees, minting costs) not modeled.
- Player behavior distributions are hypothetical (seeded but not empirical).
- NFT Officer stat bonuses not quantified in simulation.
- Marketplace liquidity and price discovery not modeled.
- Multi-account abuse detection not implemented.

## Deliverables
1. ASCEND_TOKENOMICS_V2.md — full tokenomics design
2. ECONOMIC_SIMULATOR.js — deterministic simulator
3. ECONOMIC_SCENARIOS.csv — scenario comparison
4. TREASURY_SUSTAINABILITY.md — treasury analysis
5. LAND_SUBPLOT_ECONOMICS.md — land/subplot model
6. FREE_PLAYER_FAIRNESS.md — free-player competitiveness
7. ECONOMIC_RISK_REGISTER.md — risks
8. TOKENOMICS_OWNER_DECISIONS.md — decisions needed
