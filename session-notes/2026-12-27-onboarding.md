# 2026-12-27: first campaign, commander creation and settlement view

Branch `feat/onboarding-experience`, local only. Test game: `http://localhost:5070` (instance 7, disposable LocalNet).

## What a player gets
- Opening scene, side, name, commander and doctrine, then a guided first campaign: claim, Headquarters, Mine, first collection.
- Four campaign chapters after the guide, with how long a wait takes and what to do meanwhile.
- Planet, region and settlement camera. The ground round a settlement follows the plot's real terrain.
- Market lists that fail say so and offer Try again.

## Rules kept
- Doctrine and side give no bonus or penalty, and the screens say so.
- No price, rate, reward or build time was changed. Balance concerns are written down separately for the owner.
- The guide never pays for anything.

## Fixed on the way
- The top bar had no background of its own, so it was unreadable over bright ground.
- The token button sat hidden behind the campaign card.
- A Market list that got a server error crashed the panel (Kilo finding F-01).
- The Inventory lagged behind the top bar on iron, fuel and crystal after a collection.
- At 1024 wide the guide cut the commander's name and the step count.

## Known limits
- From far away the painted planet does not match plot terrain: a plains plot can lie on painted sea until the camera is close.
- The two numbers per resource on an unclaimed plot (for example "Iron 0.82") have no unit.
- Trade requests do not yet send the session header needed when site and server are on different hosts (Codex).

Browser checks and pictures: `FRONTIER_EVIDENCE/onboarding-20261227/README.md` (outside the repository).
