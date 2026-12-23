# Retiring the "AI Battle Test" objective banner (2026-12-23)

The banner at the top centre of the game ("⚔ MISSION · KRONOS vs NEXUS-7 · 7 rival outposts
remaining") came from `client/src/components/game/ObjectiveHud.tsx`. It is removed from normal
gameplay. This note records what it did and why it could not stay.

## What the banner did

| Question | Finding |
|---|---|
| Rival assignment | Fixed pairs in `shared/battleObjective.ts`: NEXUS-7 ↔ KRONOS, VANGUARD ↔ SPECTRE. The player's faction comes from the faction-select gate. |
| Outpost count | The rival faction's `territoryCount` from the public `GET /api/factions` list. |
| Start count | Saved in `localStorage` the first time the banner rendered, per browser. Not stored on the server. |
| Do battles reduce it? | Only when the player captures a plot owned by that AI faction. |
| Win condition | Rival `territoryCount` reaches 0 (`evaluateObjective`). The player's own count was hard-coded as `playerNow: 1`, so the loss branch never used real data. |
| Achievable? | No. AI factions keep expanding into unclaimed plots, so the rival count grows faster than one player can reduce it. A single player would need to out-capture a whole AI faction's expansion to reach zero. |
| Rewards or tutorials that depend on it | None. No reward, mission, achievement or tutorial step reads the banner state. |
| Network cost | Polled the full `GET /api/factions` payload every 30 s for every open game tab. |

## What changed

- `client/src/pages/game.tsx` no longer mounts the banner, which also stops the 30-second
  `/api/factions` polling. `ObjectiveHud.tsx` is deleted; it had no other users.
- The faction-select gate still shows your rival, but as a rivalry ("⚔ Rivalry · NEXUS-7 vs
  KRONOS — KRONOS is your rival faction. Capture their territory to push them back.").
  It no longer promises clearing every outpost.
- `shared/battleObjective.ts` keeps `rivalOf`, `missionBriefing`, `rivalStanding` and
  `evaluateObjective` with their tests, for a future War Room Campaigns tab. A campaign that
  uses them must have an achievable goal tracked by the server (for example "capture 3 KRONOS
  plots this week"), not "reduce the rival to zero".
- The plot card offset in `GlobeHUD.tsx` (`top: 130`) is unchanged so nothing moves for players.

## Tests

- `client/src/pages/game.test.ts`: the game page does not import or render the banner, and the
  component file is gone.
- `shared/battleObjective.spec.ts`: no faction's briefing promises eliminating every outpost.
