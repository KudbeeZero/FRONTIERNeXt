# Private alpha: database

A separate, empty database. No local or older hosted player data is copied into it, and no seed script is run against it.
On its first start the server creates the planet and the computer factions. Later starts keep what is there.

Migrations `0000` to `0026` (without `0019`) are applied in order before the first start and noted in `schema_migrations`.
`0026_private_alpha.sql` adds two tables and changes nothing else:

- `alpha_invites`: hash of the code, for whom, valid until, used, revoked.
- `alpha_accounts`: hash of the personal key, name, game player, switched off, oldest session still accepted.

Codes and keys are never stored in readable form, so nobody can look one up later.

Checked locally with an empty PostgreSQL: after a full stop and start, two testers kept their territories, names, stores and open battle.
The connection to the hosted database has **not** been tried yet.
