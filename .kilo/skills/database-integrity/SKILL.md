---
name: database-integrity
description: "FRONTIER database integrity: Drizzle ORM + Postgres schema (server/db-schema.ts + shared/schema.ts), migrations 0000-0008, replay guard (redeemed_payments PK), idempotency checks, transfer queue lease pattern (drain claims row before sending), mining per-plot in-flight tracking, commander lock (12h), sabotage debuff storage, world events (commander_deployed, commander_minted), test vs production DB separation, no production database changes without owner approval. Use for schema, migration, and data integrity questions."
---

# Database Integrity Skill

## Schema Locations

| File | Purpose |
|------|---------|
| `server/db-schema.ts` | Drizzle PostgreSQL table definitions |
| `shared/schema.ts` | Zod schemas + shared game types (biomes, resources, combat, parcels, players) |
| `migrations/` | Drizzle SQL migrations 0000–0008 |

## Key Integrity Patterns

### Replay Guard (Land Purchase)
- `redeemed_payments` table with primary key on payment hash
- Prevents double-spend of ALGO payments
- `verifyAlgoPayment` confirms same round as Indexer

### Transfer Queue Lease Pattern
- Drain claims a row before sending (overlapping drains cannot double-send)
- Recipients who haven't opted in stay pending
- Fractional claim amounts: `numeric(20,6)` plus `first_valid_round` / `last_valid_round`
- Migration `0018` added fractional amount support

### Commander Lock
- `COMMANDER_LOCK_MS = 12 * 60 * 60 * 1000` (12 hours per deployment)
- `lockedUntil` timestamp on CommanderAvatar
- `evaluateCommander()` checks `lockedUntil > now`

### Sabotage Debuff (INTEGRITY GAP)
- `sabotageDebuffUntil` stored on player (schema.ts:314)
- `mineResources` never reads it — debuff stored but ineffective
- Data integrity issue: debuff recorded but never applied

## Migrations

| Migration | Description |
|-----------|-------------|
| 0000–0016 | Existing (per AGENTS.md) |
| 0017 | living_territory (owner-hand-applied) |
| 0018 | pending_frontier_transfer_fractional_amount (numeric(20,6), first_valid/last_valid_round) |

**Deploy order**: 0017 then 0018 (per deploy checklist)

## Test Databases

- `test:db:local` — 40/40 tests pass against disposable Postgres
- Queue DB spec: 4/4 against disposable Postgres
- Never run against production database
- No production DB changes without explicit owner approval

## Known Issues

| Issue | File | Severity |
|-------|------|----------|
| Sabotage debuff stored, never read | `db.ts:791-899` | P1 |
| Commander defenseBonus unused | `resolve.ts:55-77` | P1 |
| Crystal power opaque path | `profileAdapter.ts:354` | P1 |
| Dual mint-tracking systems | `db.ts`, `routes.ts` | P2 |
| `forwardLiquiditySplit` dead code | Imported, never called | P3 |

## Files

- `server/db-schema.ts` — Drizzle schema
- `shared/schema.ts` — Zod schemas + game types
- `server/storage/db.ts` — Mining, collect, attack, claim, transfer queue
- `migrations/0017_living_territory.sql` — Living territory migration
- `migrations/0018_pending_frontier_transfer_fractional_amount.sql` — Fractional transfer amounts
- `FRONTIER_AUDIT_OUTPUT/FRONTIER_OWNER_FINAL_REPORT.md` — Database design scorecard (7/10)