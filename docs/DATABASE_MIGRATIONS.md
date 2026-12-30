# Database migrations

`artifacts/frontier-al/migrations/0000` to `0025`, applied in order. `0019` is reserved for PR #302 and does not exist.
Locally `script/local/database.ts` applies them and notes each one in `schema_migrations`, so a second run changes nothing.

## New since GitHub `main` (`649041f`)

| Migration | Adds | Changes existing rows |
|---|---|---|
| `0025_officer_careers.sql` | tables `officer_records`, `officer_posts`, `officer_log`; column `territory_bases.crew` (may be empty); two triggers that end officer posts when a plot or subplot changes hands | no |

**Apply 0025 before starting this version, also with officer careers off.** The code reads the new column. Without it, bases fail to load.

`0026_private_alpha.sql` adds tables `alpha_invites` and `alpha_accounts`. Used only with `ALPHA_MODE`; changes no existing row. To undo it, drop both.

## Earlier ones a host may lack

`0017` and `0018` were applied by hand on the hosted database, in that order. `0020` to `0024` only add tables, indexes and one trigger.

## Going back

- **Code only:** the version before does not know the new tables and column and runs unchanged with them present.
- **Undo 0025:** go back to the older code first, then drop triggers `officer_posts_parcel_owner` and `officer_posts_subplot_owner`, function
  `officer_posts_end_with_ownership()`, the three tables and the column, and delete its row from `schema_migrations`. Officer careers are lost.
- **Damaged data:** restore the backup made before the update. Everything played since then is lost, so ask the owner first.

## Rehearsal, 2026-12-29

Done on a disposable copy of a real local game (made from an earlier backup; that game was not touched): 39 tables, 24,091 rows, among them
7 players, 2 commanders, 5 territory bases, 143 battles, 4 purchases and 5 pending token transfers. Eleven tables were empty in the copy and
got one synthetic row each, so that they were tested as well: subplots, subplot listings, commander purchases and tokens, prediction
positions and markets, plot retries, reservations, redeemed payments, seasons and the treasury ledger.

| Step | Result |
|---|---|
| Update | Only `0025` ran, 0.5 s. Every earlier value in every table is unchanged. |
| Update again | Nothing runs, nothing changes. Running the text of `0025` by hand changes nothing either. |
| Undo `0025` | The database equals the copy again, table by table. |
| Update after undoing | Runs normally. |

Not covered: the record of subplot battles was empty (its rules refuse a made-up row), and no hosted database was tried.
