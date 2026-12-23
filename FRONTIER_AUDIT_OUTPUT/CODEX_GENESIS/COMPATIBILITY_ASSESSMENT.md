# Existing Commander compatibility assessment

Scope: read-only assessment for a future integration. No application files or player records were changed.

## Existing identity and state

- `CommanderAvatar` is the current serialized identity with fields such as `id`, `tier`, `name`, legacy attack/defense values, ability, mint time, and kill count. It has no DNA v1 contract.
- Pinned latest-main shape: `players.commanders` is JSONB and `players.activeCommanderIndex` selects the current roster entry. The stable `CommanderAvatar.id` is the existing identity; `server/storage/game-rules.ts` returns the selected avatar.
- `CommanderAvatar.tier` currently has only `sentinel`, `phantom`, and `reaper`, with existing battle/economy meanings. Keep this field untouched and create a separate five-value DNA archetype. Architect and Diplomat must not acquire a tier price or battle modifier through this integration.
- A future profile must attach to the existing Commander ID and resolve the equipped Commander through the current active selection. Do not create a second inventory or identity. If selection is normalized to an ID later, backfill from the index and retain compatibility until all callers switch.
- Faction-derived `CommanderPersona` is separate from Commander origin/archetype. The current Terminal API is keyed by player and parcel, not equipped Commander ID. Extend the server-owned context to resolve the equipped Commander without forking identity state.
- Commander ASA mapping proves/records asset identity. It must not be the source of mutable gameplay DNA or private service history.
- Commander Q&A and briefing are separate services. Future UI should request the same selected Commander identity those services use; private conversation history must not be placed in public ASA metadata.

## Safe compatibility policy

1. Add a versioned DNA payload alongside existing commander fields. Do not rename/remove `tier`, `specialAbility`, `attackBonus`, `defenseBonus`, `id`, or NFT mapping.
2. New v1 payload fields: `dnaVersion`, canonical `archetype`, immutable `originalDna`, mutable `currentDna`, generator version/hash, progression state, and optional ASA reference. Store service-history references separately from DNA.
3. Legacy records without DNA remain readable and playable. Render them as **Legacy / DNA not seeded**; do not fabricate a 500-point profile during reads and do not infer archetype from tier.
4. Any one-time legacy backfill must be an explicit, idempotent, additive migration or server job with a failing-first test. Preserve all old values and record a provenance/version marker. Do not apply it to hosted/shared data as part of this proposal.
5. Wallet-free LocalNet players can receive a server-created profile without minting. ASA ownership remains optional and does not grant stats.
6. API responses may contain current/original DNA and progression, but never the raw seed or private conversation text. The client must not submit a seed or a replacement profile.
7. Keep DNA modifiers dormant until a separate gameplay unit specifies each effect, stacking order, caps, balance tests, and owner review. Existing tier-based combat values remain authoritative.

## Risks to test during implementation

- Stale `activeCommanderIndex` and empty-roster behavior.
- Existing records with partial/malformed commander JSON.
- Switching equipped Commander updates profile and tactical advice consistently without rewriting DNA.
- Concurrent starter creation/retry cannot create two identities or reroll DNA.
- Profile, inventory, equipped slot, `CommanderPersona`/Terminal context, and `commander_nfts.commander_id` all refer to one stable Commander ID while faction persona remains separate.
- Profile reload uses persisted DNA and version, not client-generated values.
- Any future migration does not alter existing fields or the currently equipped commander.
- Inactive DNA fields do not change battle, building, mining, trade, or ASCEND results.
