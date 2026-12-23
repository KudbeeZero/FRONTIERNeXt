# Commander Genesis V2 implementation handoff

The owner approved the V2 visual direction and application integration. This handoff does not authorize interference with an occupied checkout or a third open PR. No further standalone prototype versions are planned.

## Current gate

- Root `AGENTS.md` is stale. GitHub MCP says `main` is `11eb5b4868717d45abdcd0844ac35ac3146e43b1`.
- PRs #302 and #313 are open, so the owner's two-open-PR maximum is full.
- Local checkout reports `feat/globe-return-viewpoint`, four commits ahead of local `origin/main`; Claude has active uncommitted changes in `TerritoryPanel.tsx` and `mission-control/generated.ts`.
- Do not switch branches, fetch/update shared refs, edit application files, or open a branch/PR until Claude explicitly releases the checkout and a slot becomes available. No worktree may be created.

## Implementation sequence

### A — Shared deterministic DNA engine

Port the validated pure engine to the application's `shared` architecture. Add failing-first tests for five archetypes, net-zero allocations, exact 500 total, 10–90 bounds, Guardian alias, reproducibility, invalid input, bounded evolution, and all 16 acceptance vectors. Server generates with a private seed; do not accept a client seed. Do not persist or activate modifiers in this unit.

### B — Persistent Commander identity and versioning

Use the existing `CommanderAvatar.id` as the stable identity. Persist versioned DNA on that identity and preserve legacy fields. Decide and test the `activeCommanderIndex` to `activeCommanderId` compatibility path before changing stored selection. Existing records with no DNA remain playable and visibly unseeded; never infer from the old tier or silently generate on read.

### C — Commander Genesis V2 profile in game

Port V2 as focused React components inside the existing Commander panel. Use real server-owned profile data only. The prototype's sample rank, XP, origin, service history, and dialogue are fictional; omit them or mark “Not recorded” until backed by the later progression unit. Keep previews explicitly illustrative and modifiers dormant.

### D — Equipped Commander and Tactical Terminal

Resolve the same owned/equipped Commander ID across inventory, profile, and Terminal. Enforce ownership on the server and refetch after equip changes. Preserve faction persona behavior and current `CommanderAction`/battle logic. Keep wallet-free development access.

### E — Service history and earned progression

Display only persisted events and earned progression values. No synthetic records. Test reload/restart parity.

## Stable rules

- Keep the five DNA archetypes and specializations: Sentinel/Bastion Ward, Phantom/Veil Recon, Reaper/Spearpoint, Architect/Worldshaper, Diplomat/Meridian Accord.
- Keep the existing three `CommanderTier` battle/economy values separate from five DNA archetypes. Do not add Architect/Diplomat tier prices or combat effects.
- Use the V2 responsive portrait map, reduced-motion support, and readability improvements from this directory. Preserve original PNG sources.
- Do not activate gameplay modifiers, alter token economics, mint NFTs, or call chain services. Keep DNA out of combat until a distinct reviewed unit says otherwise.
- Keep application verification serial; use disposable databases only. Performance must be measured inside the actual game for C/D. A prototype browser pass is not an in-game performance result.

Detailed application architecture mapping is in `MIGRATION_PREP.md`; focused acceptance cases are in `ACCEPTANCE_TEST_PLAN.md`.
