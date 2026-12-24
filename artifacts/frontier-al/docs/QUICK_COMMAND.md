# Quick Command

The two-minute control surface for a returning player, on phone, tablet and desktop. One tap on **Quick** in the
HUD opens the Commander's report as six tiles. Each tile shows recorded game state and, when there is something to
do, runs an action that already exists.

## The six tiles

| Tile | Shows | Tap does |
|---|---|---|
| Collect resources | Resources waiting across all bases | Collects from the base holding the most (the existing `collect` action) |
| Incoming threats | Who is attacking which plot right now; otherwise recorded attacks since the last visit | Opens that base at its defences (`view_defenses`) |
| Completed construction | What finished since the last report and how many builds are still running; once you have read the report, the Commander's recorded builds instead, labelled as record | Expands the list in place |
| Manage territory | Territory count and builds in progress | Opens your base (`open_base`), or claims the free starter plot (`claim_starter`) |
| Prepare a battle | The Commander's and Officers' readiness, as reported by the server | Opens the Commander terminal, where targets are chosen and attacks planned |
| Recent history | The five most recent recorded memories, newest first | Expands the list in place |

A tile with nothing to do says so ("Nothing waiting", "No incoming attacks") and is disabled.

## Where the data comes from

- Tiles are built by `buildQuickCommand` in [shared/quickCommand.ts](../shared/quickCommand.ts), a pure function of the
  Commander's welcome briefing and recorded memories. It reads no clock beyond the `now` it is given and invents nothing.
- The briefing is the existing `GET /api/commander/:playerId/welcome`, requested fresh each time the sheet opens
  (query key `["commander-welcome", "quick", playerId]`, in the private-cache set cleared on logout and account change).
- `WelcomeBriefing.territories` (count, builds in progress, first parcel) is the one field added to the server's report.
- Actions run through the same handler as the Tactical Terminal and the welcome-back card (`TerritoryHud.onCommanderAction`),
  so there is no second code path for collecting, building or claiming.

## Limits

- Collect works one base at a time, from the base holding the most; the count shows the total across all bases.
- "Since your last report" follows the server's visit clock. It moves when a welcome-back card is dismissed, not when
  Quick Command is opened.
- "Finished since your last report" reads builds that completed after your last visit and have not been settled yet. Dismissing the
  welcome-back card moves the visit clock, and collecting or building on a base settles it, so right after either the tile
  shows the Commander's recorded builds ("Nothing new since your last report · N builds on record") rather than new ones. A
  recorded completion event would let the tile list true completion times; it is not part of this unit.
- Closing the sheet discards its report, so reopening always shows fresh numbers after an action.
- Opening the sheet reads the report, which also records new memories (additive, as the welcome card does).
