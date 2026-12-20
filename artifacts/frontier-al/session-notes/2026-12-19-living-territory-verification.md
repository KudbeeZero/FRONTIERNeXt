# 2026-12-19 — Living Territory: local verification and fixes

Branch `feat/living-territory`. Not pushed, not merged, not deployed.

## Checked in a local browser, on the local chain
- Two test players each bought a plot with local ALGO: one atomic group
  (payment, opt-in, NFT), 0.102 ALGO from the buyer, NFT held by the buyer.
  Plot, owner and holding were unchanged after restarting the stack.
- Base built to all six buildings, production collected, first-steps tutorial
  completed.
- Commander briefing, questions, action buttons, history after reload, and an
  incoming-attack alert triggered from the dev panel.
- Desktop, tablet and phone layouts.

## Found by looking, then fixed
- Local test players could not sign or see a balance.
- Header said TESTNET on the local chain; phone plot card did not name the chain.
- The command-center "Claim Territory" button opened the battle screen instead
  of buying.
- Base, Commander and Dev panels had no background (`/97` is not a Tailwind 3
  opacity step).
- Buildings were painted over by the plot tiles.
- Plot briefing still said "Unclaimed" after purchase.
- "attack NEXUS-7" was answered as a threat question.
- `/api/economics` failed without an indexer; the request log grew to 44 MB and
  included session tokens.

## Open
- A white square flashes on the globe while plot tiles load (predates the branch).
- `/api/game/state` is 14.8 MB.
- Real wallet signing, TestNet and reset-world on real data are untested.

Plan and decisions: `docs/FRONTIER_MASTER_PLAN.md`.
