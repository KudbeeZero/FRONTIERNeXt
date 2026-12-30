# 2026-12-27: large places over the planet

Branch `feat/immersive-destinations` (local only, on top of the onboarding build `bdabe35`).

## What changed for a player
- The right side is a slim five-item menu. Each item opens a large window over the planet; Return, Escape or Back leads out, and the camera goes back to where it was.
- **Commander** opens the Command Headquarters: portrait, doctrine, territory, campaign, recommendations, reports, with Officers, Academy, Armory and Doctrine along the bottom.
- **War Room**: status, incoming attacks, operations, the planet laid flat with attacks under way, battle reports, targets and recon.
- **My Land**, **Marketplace**, **World**: the same frame around the existing screens.
- **Base window**: each building says what it does, what the next level brings and costs, and any power shortage.
- **Player mode**: clock, coordinates and raw camera reset only appear with developer tools on (display menu).
- Phones keep their own panels; the crowded phone header is fixed.

## What did not change
No game rule, cost, reward, timer, payment or server route. No server file is touched. There are no ranks, experience, officer training or equipment slots in the game, and none are shown.

## Where it lives
`client/src/lib/destinations.ts` (which place a tab belongs to), `components/game/destination/` (window, menu, shared parts), `headquarters/`, `warroom/`, `land/`, `armory/ArmoryBench.tsx`, `university/AcademyHall.tsx`, `territory/BuildingCard.tsx`, `lib/buildingEffects.ts`.

## Known limits
- Test accounts cannot recruit officers, so the roster with real officers is covered by tests, not by a browser run.
- Pressing Attack in the War Room opens the existing War Table dialog, which keeps its older look. Battlefront is unchanged.
- Trading with a real offer was not exercised in this phase; its code changed only in layout.
- The dependency audit still warns, as before this branch.
