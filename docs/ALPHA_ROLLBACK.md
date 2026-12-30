# Private alpha: rollback

- **Bad version:** `fly releases` lists earlier images; deploy the last good one with `fly deploy --image`. The database stays as it is.
  Migrations so far only add things, so the version before runs with them present.
- **Close the door at once:** `fly scale count 0`. Nobody can play and nothing is lost. `fly scale count 1` opens it again.
- **One tester:** switch the account off in the administration panel.
- **Leaked administration key:** set a new `ADMIN_KEY`. **Leaked session secret:** set a new `SESSION_SECRET`; everyone signs in again with their key.
- **Damaged data:** [ALPHA_BACKUP_RESTORE.md](ALPHA_BACKUP_RESTORE.md).

Not rehearsed on the hosted app yet.
