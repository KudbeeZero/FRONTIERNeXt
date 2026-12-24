# RETURNING PLAYER ACCEPTANCE — FRONTIER

## Optimal returning-player journey (target: 2 minutes)

1. **Personalized briefing** (0:00–0:20)
   - Show "While you were away" summary: resources earned, attacks received, territory changes, building completions.
   - Data sources: `territory_players.last_seen_at`, `territory_bases` stock/accrued_at, `game_events`, `battles` (as defender), `orbital_events`.
   - Must not expose other players' private info; only aggregate/own data.

2. **Understand overnight developments** (0:20–0:40)
   - List: attacks on your territories (count, outcome), buildings completed, loot boxes earned.
   - Evidence: `game_events` (8,089 rows), `battles` (81), `orbital_events` (144) exist but no player-facing view.

3. **Collect eligible production** (0:40–0:55)
   - One-tap collect from briefing card; show amount + cooldown.
   - Endpoint: `/api/actions/collect`.

4. **Review incoming threats** (0:55–1:15)
   - Show pending/unresolved attacks, defensive status, recommended action.
   - Endpoints: `/api/battle/forecast`, `/api/actions/deploy-defense`, `/api/actions/deploy-drone`.

5. **Approve an upgrade** (1:15–1:35)
   - Show completed construction + pending upgrades; one-tap approve.
   - Endpoint: `/api/actions/upgrade`.

6. **Issue a defensive order** (1:35–1:50)
   - Quick defensive order from briefing: deploy drone / deploy defense.
   - Endpoint: `/api/actions/deploy-drone`, `/api/actions/deploy-defense`.

7. **Leave with clear confirmation** (1:50–2:00)
   - Show "All caught up" + next objective; persist `last_seen_at`.

## Existing interaction friction
- No returning-player summary endpoint or panel.
- Collection requires navigating to plot + collect button (2–3 taps).
- Construction/upgrade requires plot selection + type (3+ taps).
- Defensive actions not surfaced on mobile.
- `last_seen_at` tracked but unused for briefing.

## Acceptance criteria
- A returning player can complete steps 1–7 within 2 minutes on mobile (390×844).
- No fabricated events; all data from existing DB records.
- No exposure of other players' private data.
- Clear confirmation at end; `last_seen_at` updated.
- Works offline (cached last state) with sync on reconnect.

## Data sources (existing, no new schema)
- `territory_players.last_seen_at`, `collections`, `starter_claimed_at`
- `territory_bases` (stock, buildings, construction, accrued_at)
- `players` (iron, fuel, crystal, frontier, attacks_won/lost, territories_captured)
- `battles` (as defender: outcome, start_ts, influence_damage, resources_burned)
- `game_events` (type, ts, payload)
- `orbital_events` (type, ts)
- `loot_box_inventory` (unopened boxes)
- `commander_nfts` (commander identity)
- `plot_nfts` (minted NFTs)
- `sub_parcels` (sub-plot state)
