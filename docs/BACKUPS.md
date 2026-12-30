# Backups and watching the game

**State on 2026-12-29: built and rehearsed on made-up data on one computer. Nothing is switched on, no storage exists, no real data was sent.**

## How a copy is made

`script/backup/run.ts daily`: log in with a login that can only read → copy one single moment with `pg_dump` → seal → store → **read back and compare** → note the time → report.

- The job holds only a **public** key. It can close a copy but not open one. Whoever takes over the job or the storage cannot read a single copy.
- The **private** key opens copies. It stays with the owner and is never given to a server, GitHub or this repository.
- The copies of the last day, the week (first copy) and the month (first copy) lie under `daily/`, `weekly/` and `monthly/`.
- The job never deletes. The storage removes old files by its own rules: 30 days, 12 weeks, 12 months. Change them with `BACKUP_KEEP_DAYS`, `BACKUP_KEEP_WEEKS`, `BACKUP_KEEP_MONTHS` and print the rules with `run.ts rules`.
- A lock rule on the three folders for at least 7 days keeps even a stolen storage key from deleting or replacing copies. `status/` must stay unlocked: it is rewritten daily.

| Setting | Meaning |
|---|---|
| `BACKUP_DATABASE_URL` | Read-only login, **direct** address (not a pooled one: a copy of one moment needs one steady connection) |
| `BACKUP_PUBLIC_KEY` | The line starting `frbk-pub:` |
| `BACKUP_STORE` | `s3` (Cloudflare R2, Tigris, B2, S3) or `folder` |
| `BACKUP_ENDPOINT`, `BACKUP_BUCKET`, `BACKUP_KEY_ID`, `BACKUP_SECRET`, `BACKUP_REGION` | The storage. Region `auto` for R2 |
| `BACKUP_DIR` | For `folder` |
| `BACKUP_ALERT_URL` | Told when a copy fails |
| `BACKUP_BEAT_URL` | Told when a copy succeeds. If this falls silent, the watcher raises the alarm; that also covers a job that never started |

## Setting it up (only after the owner approves)

1. **Key.** On your own computer: `run.ts pair <new file>`. It prints the public line and writes the private key to the file.
2. **Second copy of the private key, before anything else.** Put it on a USB stick or in a password manager, away from this computer and away from the backup storage. Without the private key every copy is worthless; there is no way around that. The same holds for the older key used for the copies made by hand.
3. **Storage.** One private bucket; the rules from `run.ts rules`; a lock of 7 days on `daily/`, 28 on `weekly/` and `monthly/`; a key for this bucket only.
4. **Login.** `create role backup_reader login password '…'; grant pg_read_all_data to backup_reader; alter role backup_reader set default_transaction_read_only = on;` On a hosted database the provider may need to create it.
5. **Schedule.** It must not depend on a home computer being awake. Proposed: a small container on Fly that starts daily and stops again ([`ops/backup/Dockerfile`](../ops/backup/Dockerfile)); it sits in the database's private network, so no door is opened to the internet. The bucket is with another company, so losing the Fly account does not lose the copies. **The container has not been built or run.**
6. Run once by hand, restore that copy (below), and only then rely on it.

## Restoring

Never restore over the running game. Restore beside it, compare, then decide.

1. Fetch the wanted file from the bucket.
2. `run.ts open <file> <private key> copy.dump` checks every byte and prints when it was taken, from which version, and how many tables and rows it holds.
3. `pg_restore --no-owner --no-acl -f copy.sql copy.dump`. If the tool is newer than the server, remove the line `SET transaction_timeout = 0;`. On Fly's managed PostgreSQL also leave out the line that creates the `pg_attver` extension.
4. `psql -1 -v ON_ERROR_STOP=1 -d <new empty database> -f copy.sql`: all or nothing.
5. Compare tables and rows with step 2, start a second copy of the game on the restored database, look, then switch.

**Rehearse** the whole way with made-up data: `PG_BIN=<folder of pg_dump> node --import tsx script/backup/rehearse.ts <address of a local test database>`. It refuses any address that is not this computer. Last result: 44 tables, 21,269 rows, no difference, 66 seconds.

## Watching the game

`GET /health` says only that the server runs. With `HEALTH_CHECKS=true`, `GET /health/status` answers `ok`, `warn` or `down` for each part, with code 503 when something is down. It gives no numbers, names, addresses or error texts and asks the database at most every 15 seconds.

| Part | `warn` | `down` |
|---|---|---|
| database | slower than 1 s | no answer |
| redis | slow or gone (the game goes on without it) | never |
| world | a battle ended over 2 minutes ago and is not settled: the worker is late | more than 5 of them: the worker stands still |
| settlements | land or ASCEND owed for over 15 minutes, or given up | – |
| replays | a battle of the last day has no stored replay | – |
| errors | over 2 % of answers failed (from 20 answers) | over 25 % |
| speed / memory | a stall over 1 s / over 85 % used | – |

| Watcher | Reads | Alarm when |
|---|---|---|
| Outside, every 5 minutes | `/health/status` | not 200 twice in a row |
| Same, once an hour | the same page for the word `warn` | found twice |
| Heartbeat | `BACKUP_BEAT_URL` | silent for 26 hours |
| `run.ts age` | the note in the storage; needs no private key | older than 26 hours, missing or incomplete |

Free services that fit: UptimeRobot for the page and Healthchecks.io for the heartbeat. Their free limits and terms of use must be read again before signing up. No account was made and nobody is notified yet.
