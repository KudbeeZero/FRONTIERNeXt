# Incident: test runs wrote to a hosted database (2026-12-21)

**Status:** contained (no test process running; no remote Postgres connection open at 08:21 UTC). **Not remediated.** The hosted database has not been inspected, modified, cleaned up, restored or migrated by the agent, as instructed. Owner-led independent review pending.

**Severity:** high. The affected database may have had tables dropped and recreated, and rows inserted.

## Target
- Connection source: `DATABASE_URL` in the Windows user environment of the working machine (inherited by every shell). Value is a hosted Neon pooler: host `ep-holy-darkness-blmadpwh-pooler.c-17.us-east-1.aws.neon.tech`, database `neondb`. Credentials not recorded here.
- The repo's own test config does not stop this. `DB specs` gate only on `!!process.env.DATABASE_URL` (e.g. `server/storage/placebet.db.spec.ts:33`), so any `DATABASE_URL` set enables them.

## Affected test runs (all run as `corepack pnpm run test:server` or `pnpm exec vitest run --config vitest.server.config.ts` from `artifacts/frontier-al`, with `DATABASE_URL` set)

Times: vitest prints start time in local time. Local = UTC−6, inferred from matching the saved output file timestamps to vitest's own duration (e.g. local `02:12:29` + `29.79s` = file written `08:12:59` UTC). Owner to confirm.

| # | Start (UTC, approx) | Ended (UTC) | Command | DB specs ran? |
|---|---|---|---|---|
| 1 | 08:09:56 | ~08:10:45 | `pnpm run test:server` | yes |
| 2 | 08:10:59 | ~08:11:30 | `vitest run --config vitest.server.config.ts` | yes |
| 3 | 08:11:37 | ~08:12:07 | `vitest run --config vitest.server.config.ts` | yes |

Runs 4 (08:12:29 local → UTC 08:12:29, `DATABASE_URL` unset), 5 (08:13:30 UTC, unset), and the client suite (08:14:35 UTC) did **not** connect to the hosted database.

## Database spec files that executed against the hosted database (runs 1–3)
Each gated on `DATABASE_URL`, so all ran. Run 3 (`test-server-clean.txt`) failed 5 DB spec files: `claimwinnings`, `lootbox`, `placebet`, `snapshot`, `tradefill`. Runs 1–2 were not fully captured (run 1 output was truncated to 40 lines), so their failing-file lists are not verified. The other DB files passed in run 3 (`dbHalt`, `chainEventStore`, `replay`, `spend`, `welcomebonus`; `transferQueue` skipped).

- **DDL (`DROP TABLE IF EXISTS` then `CREATE TABLE`, autocommit):**
  - `server/storage/placebet.db.spec.ts:45-47` drops and recreates `players`, `prediction_markets`, `market_positions`.
  - `server/storage/claimwinnings.db.spec.ts:40-43` drops and recreates `market_positions`, `prediction_markets`, `treasury_ledger`, `players`.
  - `server/storage/lootbox.db.spec.ts:56-58` drops and recreates `loot_box_inventory`, `players`.
  - `server/storage/tradefill.db.spec.ts:39-40` drops and recreates `trade_orders`, `players`.
  - `server/services/chain/chainEventStore.db.spec.ts:48-49` drops `chain_events`, `purchase_intents`.
  - `server/storage/replay.db.spec.ts:53` drops `battle_replays`.
  - `server/storage/welcomebonus.db.spec.ts:47-49` drops `game_events`, `game_meta`, `players`, and recreates them.
  - `server/storage/snapshot.db.spec.ts:40` applies migration `migrations/0016_battles_battle_snapshot.sql` to the target database.
- **Database created and dropped:** `server/storage/spend.db.spec.ts:33-55` runs `CREATE DATABASE spend_<8 hex>` on the server, runs migrations into it, and `DROP DATABASE ... WITH (FORCE)` at the end. Whether the drop completed is not verified.
- **Inserts/updates (autocommit, no rollback):** fixtures in `placebet` (`pb-player-<seq>`, `pb-playerB-<seq>`, `pb-market-<seq>`), `claimwinnings` (`cw-player-<seq>`, `cw-market-<seq>`, `cw-pos-<seq>`), `tradefill` (offerer/filler ids), `lootbox` (player ids), `welcomebonus`, `spend` (random UUIDs), `snapshot`, `replay`. Lock tests use `BEGIN`/`COMMIT` on a separate client, so their writes are committed.
- **Not run against the hosted DB:** `server/services/chain/transferQueue.db.spec.ts` (refused by its own guard: requires `127.0.0.1:5544` and a `frontier_migrate_test_*` name) and `server/dbHalt.db.spec.ts` (executed; no DDL seen in the grep; not inspected further).
- **No transaction or rollback** wraps any fixture setup or DDL in these files.

## Tables potentially affected in the hosted `neondb`
`players`, `prediction_markets`, `market_positions`, `treasury_ledger`, `trade_orders`, `loot_box_inventory`, `chain_events`, `purchase_intents`, `battle_replays`, `game_events`, `game_meta`, plus any table migration `0016` touches, plus rows the fixtures inserted into any of these. A database `spend_<hex>` was created and (probably) dropped.

## Evidence of committed writes
- **Strong (from run output):** `server/storage/lootbox.db.spec` failed with `column "void_shard_vault" does not exist` and `"plasma_core_vault" does not exist` (`test-server-clean.txt`). The application code expected those columns; the table the app reads was the test's one-column `players ("id")` table. This indicates the hosted `players` table was replaced by the test's DDL.
- **Assumed, not verified:** DDL is autocommit, so each `DROP TABLE` in a spec's `beforeAll` completed before the first failure. Any rows in the dropped tables are presumed lost.
- **Not verified:** row counts before/after, whether any `neondb` data survived, whether `spend_<hex>` was dropped, and whether migration `0016` changed the hosted schema.

## Containment performed
- Confirmed no `vitest`/`tsx` test process is running (process list, 08:20 UTC).
- Confirmed no established connection to a remote Postgres (port 5432) from any process (`Get-NetTCPConnection`, 08:20 UTC). The dev server's database connection is `127.0.0.1:5544`, the local embedded Postgres.
- Unset `DATABASE_URL` and the Upstash/Redis variables for all later test runs (per-command `env -u`). **The Windows user-level `DATABASE_URL` is still set.** Recommend the owner remove it.

## Actions NOT taken (per owner instruction)
- No connection to `neondb` for inspection, cleanup, restore or migration.
- No change to the hosted database or its credentials.

## Owner actions requested
1. Remove or rename the user-level `DATABASE_URL` on this machine.
2. Check `neondb` for the affected tables and row counts, and restore from the Neon point-in-time history or a backup if needed. Decide on any restore; the agent will not do it.
3. Confirm the timezone assumption above and the exact run times.
4. Confirm whether `neondb` is production or a dev database; that changes the severity.

## Follow-up in code
Test isolation (refuse hosted URLs, require explicit disposable config, strip Redis) is implemented on branch `fix/duplicate-asa-plot-mint`; see the PR for the commit and tests.
