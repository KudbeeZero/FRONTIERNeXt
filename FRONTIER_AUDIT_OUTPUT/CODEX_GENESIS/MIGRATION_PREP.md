# Commander Genesis V2 migration preparation

**Freshness pin:** GitHub `main` at `11eb5b4868717d45abdcd0844ac35ac3146e43b1`, checked 2026-12-22. This is preparation only. No application file, schema, player record, wallet, token, or chain state was changed.

## Current application architecture

Read-only inspection of the pinned main shows:

- The client is React/TypeScript and already uses React Query, Tailwind utility classes, shared `@shared/*` types, and Vite aliases.
- `Player.commanders` is the owned roster. `CommanderAvatar.id` is the existing stable per-Commander UUID; `CommanderAvatar.tier` is one of `sentinel | phantom | reaper` and carries current battle/economy meaning.
- The `players.commanders` roster is stored in JSONB. `players.activeCommanderIndex` selects the equipped row today. `server/storage/game-rules.ts` exposes the selected Commander from that array.
- `commander_nfts.commander_id` uses the Commander ID. Preserve that same ID for profile, inventory, equipped selection, and any future chain ownership reference.
- The existing `CommanderPersona` is faction-derived and is not the owned Commander identity. `TacticalTerminal` calls `useCommander(playerId, parcelId)`; the React Query key is `["commander", playerId]`. The current Terminal API does not carry an equipped `commanderId`.
- `CommanderPanel` already owns roster switching, NFT status/claims, and Battlefront controls. The Genesis profile should be a focused child panel and must not absorb or rewrite those existing actions.

Sources: [CommanderPanel.tsx](https://github.com/KudbeeZero/FRONTIERNeXt/blob/11eb5b4868717d45abdcd0844ac35ac3146e43b1/artifacts/frontier-al/client/src/components/game/CommanderPanel.tsx), [TacticalTerminal.tsx](https://github.com/KudbeeZero/FRONTIERNeXt/blob/11eb5b4868717d45abdcd0844ac35ac3146e43b1/artifacts/frontier-al/client/src/components/game/TacticalTerminal.tsx), [shared/commander.ts](https://github.com/KudbeeZero/FRONTIERNeXt/blob/11eb5b4868717d45abdcd0844ac35ac3146e43b1/artifacts/frontier-al/shared/commander.ts), [shared/schema.ts](https://github.com/KudbeeZero/FRONTIERNeXt/blob/11eb5b4868717d45abdcd0844ac35ac3146e43b1/artifacts/frontier-al/shared/schema.ts), [useTerritory.ts](https://github.com/KudbeeZero/FRONTIERNeXt/blob/11eb5b4868717d45abdcd0844ac35ac3146e43b1/artifacts/frontier-al/client/src/hooks/useTerritory.ts), [db-schema.ts](https://github.com/KudbeeZero/FRONTIERNeXt/blob/11eb5b4868717d45abdcd0844ac35ac3146e43b1/artifacts/frontier-al/server/db-schema.ts).

## Type and identity boundaries

1. Keep `CommanderTier` separate from a new DNA `CommanderArchetype`. Sentinel, Phantom, and Reaper tiers still drive existing attack/defense values, costs, and battle rules. Architect and Diplomat must not become new tiers or receive gameplay/economic values through this visual integration.
2. Keep one identity key: `CommanderAvatar.id`. Treat display name and archetype as attributes, never as identity keys. Associate a persisted, versioned DNA profile with that ID.
3. Preserve `activeCommanderIndex` during a compatibility window. If an `activeCommanderId` is added later, backfill from the current array and keep a tested fallback until all callers use IDs. Reject IDs outside the player's owned roster on the server.
4. Make the Terminal resolve the same equipped Commander ID as Inventory and Profile. Preserve `CommanderPersona` as faction flavor where still needed; do not create a second local identity state.
5. Existing Commander JSON without DNA stays playable and byte-for-byte compatible in legacy fields. Display an explicit unseeded legacy state; do not infer DNA from `tier` or generate a profile during a read.
6. The V2 HTML contains fictional rank, XP, origin, and service-history examples. Those are not current game data. Do not show them as fact inside Frontier until their values are persisted in implementation unit E; use “Not recorded” or omit the field in earlier units.

## V2 component port map

Target folder after checkout release: `client/src/components/game/commander-genesis/`. Keep UI sections small and pass a typed, server-fetched profile down from the parent.

| V2 section | App component boundary | Data contract |
|---|---|---|
| Dossier portrait and identity | `CommanderIdentityHeader` | Existing `CommanderAvatar.id`, owned name/tier, persisted DNA archetype; no static sample identity on a gameplay surface |
| Five doctrine cards | `CommanderArchetypeSelector` | Five DNA archetypes and specialties; selection switches to an owned Commander or opens the authorized creation flow, never fabricates a second Commander |
| Radar, traits, budget | `CommanderDnaProfile` with `DnaRadar`, `TraitRegister`, `DnaBudget` | Read-only persisted 10-trait vector, schema/generator version; client does not generate or submit a seed |
| Comparison and projections | `ArchetypeComparison` | Bounded illustrative comparisons labeled as simulation; no live combat/economy modifiers |
| Evolution branch | `CommanderEvolutionPath` | Only persisted, earned values; hide unavailable progression until unit E |
| Tactical voice | `CommanderVoicePreview` | Prototype examples stay in preview mode. The live Terminal gets identity from the equipped Commander via the server |
| Service record | `CommanderServiceHistory` | Render server-backed events only after unit E; do not copy prototype examples into a player's history |

Use the existing UI primitives, keyboard focus conventions, and reduced-motion preference. Keep the profile as a collapsible/contained section inside the existing Commander surface. Keep unrelated Battlefront, NFT, and equipment operations in their present components.

## Portrait assets

The five original PNGs remain in `assets/`. `prepare_commander_portraits.mjs` generated three WebP candidates per portrait in `assets/responsive/`; the approved V2 page and its browser verifier use the responsive `srcset` now.

- Candidate widths: 384, 768, and 1080 pixels. Use `sizes` for actual card/hero width and device-pixel ratio. Cards lazy-load; one dossier hero is high priority.
- WebP quality: 82. Per-image dimensions and bytes are in [portrait-manifest.json](assets/responsive/portrait-manifest.json).
- Source PNGs: 11,872,043 bytes total. The 1080w WebP candidates total 658,768 bytes (about 94.5% below the combined original PNG size); an actual browser chooses one candidate per displayed portrait rather than downloading every size.
- V2 browser verification cold-loaded 768w for the desktop/tablet hero and 384w for both mobile heroes. The five images, controls, and page errors were checked at desktop, tablet, and mobile sizes.
- Integration target: add originals and responsive variants under the existing Vite asset alias (`@assets`) and import a typed portrait map. Retain a PNG fallback for any consumer that needs it. No image package dependency was added.

## Implementation order and boundaries

- **A — Shared deterministic DNA engine:** port `genesis_math.ts` to a pure `shared` module; server-generated seed only; preserve all acceptance fixtures; test exactly 500 points, 10–90 bounds, five balanced archetypes, Guardian alias, deterministic repeatability, bounded evolution. Do not connect modifiers.
- **B — Persistent identity and versioning:** add server-owned DNA/version data to the existing Commander identity path; preserve legacy fields, active selection, idempotency, and wallet-free dev access. Test with MemStorage and disposable Postgres only.
- **C — In-game profile:** mount the port map inside the existing Commander surface and show only persisted/real values. Keep modifier disclosures and previews visibly inactive.
- **D — Equipped Commander and Terminal:** use the existing Commander ID in inventory/profile and the Terminal query/API; check ownership server-side; invalidate/refetch on switch and reload.
- **E — Service history and earned progression:** source it from persisted game events and earned counters; no synthetic samples.

Do not mint NFTs, call algod/indexer, issue blockchain transactions, change token economics, add profile rerolls, or activate gameplay effects. The Terminal changes must not alter `CommanderAction` resolution, battle math, or server authority.

## Release readiness

GitHub currently has PRs #302 and #313 open, which fills the two-PR maximum. PR #302 is based on `96b0855…`, while PR #313 is based on current `main`. Local checkout is `feat/globe-return-viewpoint`, four commits ahead of local `origin/main`; Claude is active and `TerritoryPanel.tsx` plus `mission-control/generated.ts` are modified. Do not switch branches, fetch shared refs, or edit application files until the checkout is explicitly released. When both ownership and a PR slot are clear, refresh main, confirm CI against the exact head, create the one focused integration branch, and open only the authorized draft PR. Do not merge automatically.
