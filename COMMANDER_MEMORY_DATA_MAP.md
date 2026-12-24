# COMMANDER MEMORY DATA MAP — FRONTIER

## Existing records that can support persistent Commander memories

### Commander identity (commander_nfts)
- `commander_id` (UUID) — primary key
- `asset_id` (string) — on-chain ASA ID
- `minted_to_address` (string) — owner wallet
- `minted_at` (bigint) — mint timestamp
- `algo_payment_tx_id` (string|null) — payment tx
- → Supports: identity, ownership, mint provenance, mint timestamp

### Commander progression (players.commanders JSON array + active_commander_index)
- `commanders` (jsonb array) — DNA traits, archetype, level, XP, mastery tier, specialization branch, prestige count
- `active_commander_index` (int) — which commander is active
- → Supports: DNA, archetype, level, XP, mastery, specialization, prestige

### Commander messages (commander_messages)
- `commander_id`, `player_id`, `message`, `role` (user/assistant), `ts`
- → Supports: conversation history, terminal interactions

### Battle records (battles)
- `commander_id` (nullable) — which commander participated
- `attacker_id`, `defender_id`, `target_parcel_id`, `source_parcel_id`
- `attacker_power`, `defender_power`, `troops_committed`, `crystal_burned`
- `outcome`, `rand_factor`, `start_ts`, `resolve_ts`
- `battle_snapshot` (jsonb) — full battle state
- `influence_damage`, `resources_burned`
- → Supports: battle history, power, outcomes, timestamps, snapshots

### Battle replays (battle_replays)
- `battle_id`, replay data (8-phase cinematic)
- → Supports: replayable battle history

### Game events (game_events)
- `type`, `ts`, `payload` (jsonb) — 8,089 rows
- → Supports: event timeline, activity log

### Orbital events (orbital_events)
- `type`, `ts`, `payload` — 144 rows
- → Supports: planetary event history

### Territory (territory_bases, territory_players)
- `territory_bases`: buildings, construction, stock, accrued_at, parcel_id, owner_id
- `territory_players`: food, research, starter_claimed_at, collections, last_seen_at, prefs
- → Supports: base history, construction timeline, resource accrual

### Player progression (players)
- attacks_won, attacks_lost, territories_captured
- total_iron_mined, total_fuel_mined, total_crystal_mined
- total_frontier_earned, total_frontier_burned
- → Supports: lifetime stats, progression narrative

### Plot NFTs (plot_nfts)
- plotId, assetId, mintedToAddress, mintedAt
- → Supports: NFT ownership history

### Loot (loot_box_inventory)
- 73 rows of loot box contents
- → Supports: loot history, rewards narrative

## Accurate briefing generation (no invented events)
- Briefing must be derived ONLY from existing DB records (game_events, battles, territory_bases, commander_messages, etc.).
- Never fabricate events; only summarize what's in the records.
- Filter by commander_id / player_id to scope to the player's own history.
- Time-window: events since `territory_players.last_seen_at` (or commander's last active ts).
- Aggregate, don't expose other players' private data: show counts/outcomes, not other players' resource totals or private messages.

## Obsidian-compatible vault design (planned)
- Each Commander gets a vault (markdown files) keyed by commander_id.
- Files: `commander.md` (identity/DNA), `battles.md` (battle log), `territory.md` (base history), `economy.md` (resource flow), `memory.md` (narrative notes).
- Links: `[[plot-123]]`, `[[commander-abc]]`, `[[faction-nexus]]` — Obsidian-style wikilinks.
- Backed by existing DB records; vault is a derived view, not a new source of truth.
- No new schema needed initially; vault can be generated on-demand from existing tables.
- Privacy: only the owning player's data; other players' private info never exposed.

## What's missing for full Commander memory
- No `commander_memory` table yet (would store narrative notes, preferences, learned patterns).
- No event-to-memory pipeline (game_events → commander narrative).
- No vault export/import (Obsidian sync).
- These are proposed features, not implemented.
