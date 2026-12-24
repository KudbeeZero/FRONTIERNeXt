# Treasury Sustainability

## Accounting conservation
- All flows tracked: ASCEND reserve, ALGO reserve, reward pool, prize pool, dev allocation, ops expense, faction treasury, emergency reserve, burned.
- Invariant: totalIn = totalOut + burned + reserves (verified in simulator).
- Actual token burns (on-chain ASCEND destruction) distinguished from internal ledger deductions (spent ASCEND moved to treasury).

## Scenario results
- 1000 players / 90 days: treasury ASCEND reserve 9,697; ALGO 776; burned 638. Ops cost ~10/day. Sustainable while marketplace active.
- 1000 players / 365 days (decline): reserve 33,312; ALGO 3,172; burned 2,678. But active players dropped to 358 (64% decline). Treasury grew because emissions continued to inactive players' parcels.
- 10,000 players / 30 days: reserve 29,422; ALGO 2,520. Ops cost 100/day. Sustainable with activity.

## Depletion risk
- No new paying players for 12 months: treasury ops costs (~0.01/player/day) deplete reserves within ~90 days at 1000 players without marketplace activity.
- Emergency reserve (10% of inflows) provides ~30-day buffer.
- Recommendation: ops costs must scale with active (not total) players; pause non-essential spending when active < 20% of total.

## Burn vs deduction
- Burn: on-chain ASCEND destruction (permanent supply reduction). Modeled at 1% of spent ASCEND.
- Internal deduction: spent ASCEND moved to treasury (re-spendable). Modeled as 5% marketplace fee + 2% claim tax.
- Critical: only on-chain burns reduce circulating supply; internal deductions do not.
