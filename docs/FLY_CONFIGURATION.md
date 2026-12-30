# Private alpha: Fly.io configuration

| Item | Value |
|---|---|
| App | `frontiernext-kudbee` (created, nothing deployed) |
| Region | `iad` |
| Machine | one `shared-cpu-1x`, 1 GB, always on |
| Database | managed Postgres `frontiernext-db`, 256 MB plan, `iad`, empty, not attached |
| Health check | `GET /health` every 15 s |
| Estimated cost | about 11 to 12 USD a month before any plan credit |

Settings are listed in [alpha.env.example](../alpha.env.example). `fly.toml` for the alpha is kept outside the repository, because the
one in the repository belongs to the older public site.

Why one machine: rate limits, live connections and the world's clock live in the server's memory. Two machines would disagree.

Secrets by name: `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_KEY`. Nothing else belongs there; the Fly token never goes into the game.
