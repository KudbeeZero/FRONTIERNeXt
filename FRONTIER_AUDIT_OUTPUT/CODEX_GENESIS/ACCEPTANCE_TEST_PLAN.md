# Commander Genesis application acceptance test plan

**Status:** prepared for port; these application tests have not run because Claude still owns the active checkout. The names below are proposed focused tests, not existing passing tests.

## Test fixtures

- Reuse the five balanced, deterministic profiles and 16 acceptance vectors in this directory, including the Guardian-to-Sentinel legacy alias vector.
- Use test-only Commander IDs such as `cmd-sentinel-a` and `cmd-diplomat-b`; never seed sample names or profiles into a game player.
- Include one legacy `CommanderAvatar` with no DNA, an existing tier, nonzero battle stats, and a stable ID. Compare all legacy fields before and after profile reads and restart.
- Use a disposable PostgreSQL database for DB specs. Use MemStorage for logic-only behavior. Never point DB specs at the game database.

## Acceptance cases

| Proposed test | Acceptance assertions | Planned home / gate |
|---|---|---|
| `commanderIdentityConsistency.spec.ts` | The same `CommanderAvatar.id` is returned in the roster, selected profile, equipped state, and Commander NFT association. A duplicate display name cannot conflate IDs. A different player's ID is rejected. | `server` service/route tests plus `CommanderPanel` client test |
| `commanderDnaPersistence.db.spec.ts` | Server creates once; after storage reload and server restart, the exact ten values, version, archetype, stable ID, and profile hash are unchanged. Retried creation returns the same profile and does not reroll. Database path uses a disposable DB only. | focused server DB spec, serial run |
| `commanderLegacyCompatibility.spec.ts` | Existing record with no DNA remains readable, keeps its ID/tier/name/attack/defense/specialAbility/mintedAt/totalKills, and is labeled “Legacy / DNA not seeded.” No DNA is inferred from a tier and no read mutates the row. | `server` storage + `CommanderPanel` regression tests |
| `equippedCommanderSync.spec.ts` | Switching to a roster-owned ID updates `activeCommanderId` (or the compatibility adapter from `activeCommanderIndex`), profile and Terminal data agree, and reload returns the same Commander. A stale query response cannot restore the previous identity. | storage/service + React Query hook test |
| `tacticalTerminalIdentity.spec.tsx` | Terminal session is requested for the equipped Commander ID and returns that same ID. A non-owned ID is rejected. Existing actions and faction persona behavior remain correct; no DNA modifier changes action or battle output. | `TacticalTerminal` client test and focused server route test |
| `CommanderGenesis.mobile.spec.ts` | At 360×800, 390×844, 768×1024, and desktop, portrait and name remain prominent, the primary controls are reachable, labels do not clip, no horizontal overflow occurs, keyboard focus works, and `prefers-reduced-motion` disables decorative animation. | browser acceptance run after UI unit |

## Required failing-first evidence

1. Write the focused test before each implementation unit and run it against the old code to record the expected failure.
2. Implement only the corresponding unit, then rerun its test and dependent tests.
3. After A/B, verify vectors and persistence. After C/D, verify identity across actual Inventory, Profile, and Terminal. After E, verify a real stored service event/earned progression reference.
4. Run test suites one at a time and capture in-game screenshots/video for C/D. Mark chain, database, browser, or restart evidence untested when its required environment is absent.

## Non-goals for these tests

- No combat, battle-resolution, building, trade, mining, ASCEND, or token-economy modifier assertions that approve new behavior.
- No NFT mint, chain transaction, wallet signature, MainNet, or TestNet activity.
- No test may promote fictional prototype rank, XP, origin, service history, or dialogue examples into a player's live profile.
