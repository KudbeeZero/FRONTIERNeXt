# Commander memory

What a player's personal Commander remembers about their civilization, and the welcome-back briefing built from it.

## Rules

- **Postgres is authoritative.** Table `commander_memories` (migration `0022`), one row per memory, `UNIQUE (player_id, memory_key)`.
- **Derived, not invented.** `deriveMemories` (`shared/commanderMemory.ts`) turns verified server state into memories. Its inputs are territory, base buildings, resolved battles, Officers, the doctrine and terminal focus. It uses no paid AI and generates no free text.
- **Deterministic keys.** The same fact always produces the same key, so ingestion is idempotent across retries, concurrent requests and restarts. Example keys: `first_settlement`, `build:<parcel>:headquarters:1`, `battle:<parcel>:<resolveTs>`, `officer:<id>`.
- **History is never rewritten.** `INSERT … ON CONFLICT DO NOTHING`. The one exception is `objective`, the current objective, which is updated in place.
- **Account-scoped.** Every read and write is filtered by the session player's id (routes go through `assertPlayerOwnership`). Memories never move with an Officer. Deleting a player cascades to their memories.
- **No financial effects.** Nothing here reads or writes balances, tokens or chain state.

## When memories are recorded

`GET /api/commander/:playerId/welcome` runs on arrival. It gathers the Commander context, records any new memories, and returns the briefing. The briefing is shown when the player was away for more than 10 minutes and has named their Commander. `POST /api/actions/commander/welcome-seen` marks the visit.

## Kinds

| kind | example |
|---|---|
| `naming` | You named me Vesper |
| `preference` | We chose the diplomat doctrine · You prefer an economy focus |
| `first_settlement` | Our first settlement: Plot #1211 |
| `territory` | Our territory reached 5 plots |
| `construction` | First Headquarters completed on Plot #1211 |
| `battle` | We held Plot #7 against KRONOS |
| `officer` | Officer Reaper #1 joined the Command Network · assigned to lead |
| `objective` | Current objective: Build a Mine |

## Obsidian compatibility (optional)

`GET /api/commander/:playerId/memories?format=markdown` returns one note:
- YAML frontmatter;
- a heading per kind;
- `[[Plot #N]]` and `[[Officer Name]]` wiki links.

The Commander tab's **Copy as Markdown** button uses it. A vault export can write these notes to disk later. Gameplay never needs Obsidian, and no per-player files are written on the server.

## Tests

- `shared/commanderMemory.spec.ts`: derivation, determinism, Markdown, briefing (9 tests).
- `server/commander/memory.db.spec.ts`: Postgres idempotency under concurrency, restart persistence, the objective update, isolation, and DB-level constraints (5 tests).
- `client/.../WelcomeBackBriefing.test.tsx`: briefing and memory views (5 tests).
