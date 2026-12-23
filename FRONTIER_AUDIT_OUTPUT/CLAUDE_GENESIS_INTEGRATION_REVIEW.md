# Commander Genesis 6B — independent integration review (Claude, 2026-12-22)

Reviewer: Claude (independent review, integration validation, browser verification). Owner of 6B: **Codex** (owner decision 2026-12-22). Codex's engine is authoritative. This review changes nothing in Codex's files.

Freshness: `main` at `c3d12f8`; #314 open and held for the owner's playtest; #302 open. The next free PR slot is reserved for Genesis.

## 1. Fixtures and math — verified
- Codex's own checks pass here: TypeScript parity (15 vectors, 5,000 profiles) and the Python suite (12 tests).
- **Independent recomputation from `DNA_V1_SPEC.md` alone** (no use of Codex's code): **15/15 vectors match** in DNA and SHA-256; all five templates total 500; every value is within ±3 of its template and within 10–90; all five archetypes are covered.
- Suggestion: add one acceptance vector whose input is `"Guardian"` (expected identical to the same seed with `"sentinel"`), so the alias is pinned by a fixture, not only by an assertion in the verifier.

## 2. Integration requirements — findings for unit A/B (ordered by risk)

1. **The server seed must never reach a client (important).** `players.commanders` (JSONB) is sent to clients inside player objects through the game-state routes. Verified: `scopeGameStateFor` (`server/stateScope.ts:54-63`) passes **every** player's `commanders` array through unchanged; `redactPlayerEconomics` (lines 31-48) clears only resources and vaults. So a seed stored on `CommanderAvatar` would reach every connected player, rivals included. Store it server-only (a separate table or column keyed by Commander id), or strip it in `scopeGameStateFor`. Add a test that no client-facing payload (game state, player, commander-stats, terminal session) contains a seed field.
2. **Who may see whose DNA.** `scopeGameStateFor` already redacts other players' economics. Decide whether rivals' DNA is visible; until decided, show DNA only for the viewer's own Commanders, and test it.
3. **Legacy Commanders need an explicit, authorized seeding path (owner decision).** The rules forbid inferring DNA from `tier` or generating on read, so every existing Commander stays "Legacy / DNA not seeded" until something seeds it. Options: (a) a one-time "Begin Genesis" action per Commander, with the server generating, idempotent, and the player choosing the doctrine; (b) leave legacy Commanders unseeded for good. Recommend (a), but it needs the owner's choice.
4. **Choosing the archetype stays out of the mint transaction.** Minting spends ASCEND and is on the economy path. Seed after mint through its own endpoint, so 6B never touches mint, cost or chain code.
5. **Creation idempotency** must hold across MemStorage and Postgres (`mem.ts` and `db.ts` are separate implementations that must not be unified). Test retry-returns-same in both.
6. **`activeCommanderIndex` compatibility:** keep it as the stored selection during 6B; resolve the equipped Commander *id* from it in one place (`game-rules.ts` already does `commanders[activeCommanderIndex]`). Do not add `activeCommanderId` until a unit needs it.

## 3. Placeholder to real identity — what may be shown

Real data that exists today (no invention needed):

| V2 field | Real source | Notes |
|---|---|---|
| Name | `CommanderAvatar.name` (for example "Sentinel #1") | Real but generic; renaming is a separate feature, not 6B |
| Tier, attack/defence, ability | `CommanderAvatar` + `COMMANDER_INFO` | Battle values, already live |
| Commissioned | `CommanderAvatar.mintedAt` | Real timestamp |
| Combat record | `/api/players/:id/commander-stats` (battles, wins, losses, win rate, streak, biggest victory) | Derived from stored battles per Commander id |
| Kills | `CommanderAvatar.totalKills` | Real counter |
| Affiliation | the player's faction | Real; the faction persona (for example Marshal Kestrel) is the faction's officer, not the Commander |
| Equipped / deployed | `activeCommanderIndex`, `lockedUntil` | Real |
| NFT status | `commander_nfts` + `CommanderNftStatus` | Real; read-only in 6B |
| DNA, archetype, generator version | new in unit A/B | Real once seeded; "DNA not seeded" before |

**Not recorded anywhere today, so must read "Not recorded" or be omitted until unit E creates a real source:** XP, level, rank, origin story, callsign, achievements, service-history narrative, Commander dialogue. The V2 sample (Anika Rao, Level 16, 29,700 XP, origin record) must never appear as a player's data.

Portraits: an unseeded legacy Commander has no archetype, so it must not get an archetype portrait inferred from its tier. Use a neutral "unseeded" frame, clearly labelled.

## 3a. Owner decisions (2026-12-22) — binding for units A to E

1. **Begin Genesis approved.** Existing Commanders stay unseeded until their authenticated owner explicitly starts Genesis. The player picks one of five doctrines (Sentinel, Phantom, Reaper, Architect, Diplomat), sees strengths, weaknesses and strategic implications, and confirms. The server generates DNA **exactly once**: no rerolls, no duplicates under concurrent requests or interrupted connections. Identity, ownership, battle tier, combat record, equipped state and NFT status are preserved byte-for-byte.
2. **Private seed.** Never on `CommanderAvatar` or any serialized client-facing object. Dedicated server-only storage. Explicit **owner** and **public** response models.
3. **Visibility.** Owners see their full DNA. Rivals see only approved public information. Leave room for future intelligence/reconnaissance mechanics without exposing generation data.
4. **Ceremony (unit C):** portrait reveal, doctrine selection, animated DNA constellation, trait reveal, faction colours, Commander introduction, final confirmation before the irreversible generation, Tactical Terminal introduction afterwards. Reduced motion and mobile supported.
5. **Data integrity:** only recorded data; unrecorded fields labelled. Add the **Guardian alias acceptance vector** (Codex).
6. **Sequence:** A engine · B private persistence and authorized generation · C profile and ceremony · D equipped Commander and Terminal · E earned progression and service history. No minting, token costs, chain transactions or gameplay modifiers in A to E.

## 3b. Every response path the seed test must cover (inventory from `main` `c3d12f8`)

A test should build a seeded Commander, then call each path and assert that no response body contains the seed (as hex or base64) or any `seed` key. Owner-only DNA must not appear in a rival's view.

| Path | Where | Expectation |
|---|---|---|
| `GET /api/game/state` (scoped) | `server/stateRoutes.ts:19`, `scopeGameStateFor` (`stateScope.ts:54`) | no seed; rivals' Commanders carry public fields only |
| `GET /api/game/slim-state` | `routes.ts:1626` | no seed (also called by the Frontier MCP) |
| `GET /api/game/player/:id`, `/api/game/player-by-address/:address` | `routes.ts:1646`, `1662` | no seed; owner vs public model |
| `GET /api/game/leaderboard`, `/api/commanders/leaderboard`, `/api/trade/leaderboard` | `routes.ts:1947`, `4205`, `3408` | no seed; public fields only |
| `GET /api/players/:id/commander-stats`, `/battle-stats` | `routes.ts:4191`, `4176` | no seed |
| `POST` mint avatar (returns `avatar`), `POST /api/actions/switch-commander` | `routes.ts` ~2445, `2678` | no seed in the returned Commander |
| `GET /nft/metadata/commander/:commanderId`, `/api/nft/commander/:commanderId` | `routes.ts:1249`, `1341` | no seed; no DNA in metadata during 6B |
| Tactical Terminal: `GET /api/commander/:playerId`, `POST /api/actions/commander/ask` | `territory/routes.ts:104`, `126` | no seed |
| Intelligence: `/api/intelligence/commander-briefing`, `/commander-answer` | `intelligence/routes.ts:14`, `39` | no seed (both are MCP tools) |
| WebSocket: `sync_hello` and every feed message | `wsServer.ts:293`, `301`, `319`; `stateFeed.ts` | no seed in any frame |
| Dev tools: `/api/dev/tools/state`, `/nfts`, `/transactions` | `dev/routes.ts:55`, `172`, `188` | no seed even in dev diagnostics |
| Frontier MCP (`frontier_mcp.py`, outside the repo) | calls slim-state, leaderboard, briefing, answer, blockchain status | covered by the server paths above |
| Logs and exports | any `console.log` of a Commander or player object; any export route | no seed printed or exported |

## 3c. Begin Genesis concurrency and interruption tests (unit B)
- Two simultaneous Begin Genesis requests for one Commander: exactly one generation; both responses return the same DNA; one seed row.
- A retry after a dropped connection returns the original DNA (idempotent on Commander id), even with a different doctrine in the retry: the first committed doctrine wins and the response says so.
- A request for a Commander the caller does not own, a non-existent Commander, or an already-seeded Commander: rejected or returns the existing record, never a new one.
- Restart between commit and response: after restart the DNA and seed row are unchanged.
- Both storage backends (MemStorage and Postgres); `mem.ts` and `db.ts` must not be unified. Postgres uses a unique constraint (or equivalent) on Commander id, so a second insert cannot succeed.

## 4. Verification Claude will run for each Genesis PR
- Code review of the diff (high effort), focused on seed exposure, tier/archetype separation, legacy byte-compatibility and no read-time generation.
- Re-run of the 15 vectors against the ported `shared` module.
- Ceremony (unit C), in the real game: the five doctrines each show strengths, weaknesses and implications before confirmation; nothing is generated until the final confirm; a second tap or a reload during generation does not create a second profile; after confirmation the revealed DNA equals the persisted DNA; the Terminal introduction names the same Commander id; reduced motion replaces the constellation animation with a static reveal; 360×800 keeps the confirm button reachable without horizontal scroll.
- In-game browser checks (desktop, tablet, 390×844 and 360×800 mobile, reduced motion): a legacy Commander shows "DNA not seeded"; a seeded one shows the same DNA after reload and server restart; no fictional values appear; no wallet requests; no page errors.
