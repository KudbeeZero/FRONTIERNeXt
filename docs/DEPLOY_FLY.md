# Deploying the FRONTIER backend to Fly.io

The FRONTIER backend (`artifacts/frontier-al`) is deployed to Fly.io as
**`frontiernext`** in region **`ord`**, behind **`https://api.frontierprotocol.app`**.
The player frontend is served separately by Cloudflare Pages at
`https://frontierprotocol.app`.

> The backend also serves its own copy of the game UI (Vite build in
> `dist/public`), but players should reach the game via the Cloudflare Pages URL.
> `api.frontierprotocol.app` is the API/WebSocket origin.

## What's in the repo root

Fly's **"Deploy from GitHub"** flow scans the **repo root of the default branch
(`main`)**, so the deploy files live at the root even though the backend is a
subfolder:

- **`Dockerfile`** — multi-stage. Builds the whole pnpm workspace (client via
  Vite, server via esbuild → `dist/index.cjs`), then ships a production-only
  `pnpm deploy` bundle. Runs `node dist/index.cjs`.
- **`fly.toml`** — `app = frontiernext`, `primary_region = ord`,
  `internal_port = 5000`, a `GET /health` check, one always-on machine.
- **`.dockerignore`** — keeps `node_modules`, `.git`, `dist`, `.env`, logs and
  heavy non-build assets out of the build context.

No application code was changed: the server already reads `process.env.PORT`
(default `5000`) and binds `0.0.0.0` (`server/index.ts`), and exposes
`GET /health` → `200 OK`.

## Runtime facts

| | |
|---|---|
| Runtime | Node 22 (matches CI; `@types/node` ^20, runtime tested on v22) |
| Package manager | pnpm 10.33.0 (corepack, matches CI) |
| Build | `pnpm --filter @workspace/frontier-al run build` (Vite + esbuild) |
| Start | `node dist/index.cjs` (cwd `/app`, serves `dist/public`) |
| Listen | `0.0.0.0:${PORT:-5000}` |
| Health | `GET /health` → `200 "OK"` |

## Secrets & env vars

Set as Fly **secrets** (never commit). Full descriptions in
`artifacts/frontier-al/docs/DEPLOYMENT_ENV_CHECKLIST.md` and `ENV_VARS.md`.

Required to boot:

```bash
fly secrets set -a frontiernext-kudbee \
  DATABASE_URL="postgres://…?sslmode=require" \
  SESSION_SECRET="$(openssl rand -hex 32)" \
  PUBLIC_BASE_URL="https://api.frontierprotocol.app" \
  ALGORAND_ADMIN_MNEMONIC="…25 words…" \
  ALGORAND_ADMIN_ADDRESS="…admin address…"
```

Strongly recommended for production:

```bash
fly secrets set -a frontiernext-kudbee \
  ADMIN_KEY="$(openssl rand -hex 32)" \
  CLIENT_ORIGIN="https://frontierprotocol.app"
  # add UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN ONLY if you run >1 machine
```

Non-secret env (`NODE_ENV`, `PORT`, `ALGORAND_NETWORK=testnet`) is set in
`fly.toml` `[env]`. `ALGORAND_NETWORK` must stay `testnet` unless the move to
mainnet has cleared `/mainnet-gate` **and** the `algo-auditor`.

### CORS

CORS is an explicit allowlist driven by `CLIENT_ORIGIN` (comma-separated, **no
wildcard** — credentials/cookies are in play). Set it to the exact frontend
origin(s):

```
CLIENT_ORIGIN=https://frontierprotocol.app
```

Add any additional origins actually used (e.g. `https://frontieralgo.pages.dev`
for the Cloudflare Pages preview) as extra comma-separated entries.

## Database migrations

Migrations are **applied manually** out-of-band (the app does not run them at
boot, and there is intentionally **no Fly `release_command`** for them — schema
changes are out of scope for deployment). Before first traffic, ensure the
schema is applied to `DATABASE_URL` (see `artifacts/frontier-al/migrations/` and
the data-reconciliation docs).

> **Symptom of an un-migrated DB:** `/health`, `/api/time`, and
> `/api/blockchain/status` return `200`, but `GET /api/game/state` returns
> **500 `{"error":"Failed to fetch game state"}`**. The first game-state read
> lazily runs the seeder, whose first action is an `INSERT` into `game_meta`; if
> the tables don't exist that throws. Apply the schema, then the **world
> auto-seeds** (21,000 plots + 4 AI factions) on the next `/api/game/state` —
> no manual seed step.

### Applying the schema

`drizzle-kit` is a **devDependency** and is **not** in the Fly production image,
so `db:push` cannot run on the Fly machine. Run it from somewhere with the repo
+ dev deps + network access to the DB. Two options:

- **Locally:** `DATABASE_URL="postgres://…?sslmode=require" pnpm --filter
  @workspace/frontier-al run db:push`
- **One-tap (no computer):** the **`.github/workflows/db-push.yml`** workflow
  ("DB Push (migrate schema)"): Actions → Run workflow. It needs a **repo secret
  `DATABASE_URL`** (same connection string as the Fly secret). The GitHub runner
  must be able to reach the DB over the public internet — fine for Neon /
  Supabase / any public Postgres, **not** a Fly-internal `*.flycast` /
  `*.internal` address. `drizzle-kit push` is idempotent (re-runs are no-ops; a
  first run on an empty DB only CREATEs tables).

## Deploy (owner runs these)

```bash
# 1. Create the app without deploying (links this repo's fly.toml).
fly launch --no-deploy --name frontiernext --region ord
#    (or validate the image only: fly deploy --build-only)

# 2. Set secrets (see above).
fly secrets set KEY=value -a frontiernext-kudbee

# 3. Deploy.
fly deploy -a frontiernext-kudbee

# 4. Issue the TLS cert for the API hostname.
fly certs add api.frontierprotocol.app -a frontiernext-kudbee
```

## Cloudflare DNS (after a successful deploy)

`api.frontierprotocol.app` already exists in Cloudflare but is not yet pointed at
Fly. After the deploy + `fly certs add`:

1. Point the record at the target Fly gives you (`fly certs show
   api.frontierprotocol.app -a frontiernext-kudbee`) — typically a `CNAME` to
   `frontiernext-kudbee.fly.dev` (or the A/AAAA it requests).
2. Set it **DNS-only (grey cloud)** while Fly issues the certificate. You may
   re-enable the orange proxy afterward if desired, but grey-cloud avoids cert
   issuance problems.

## Frontend API wiring (Cloudflare Pages — document only)

The frontend reads the backend origin from Vite env vars at build time:

- `VITE_API_URL=https://api.frontierprotocol.app` — REST base
  (`client/src/lib/queryClient.ts`).
- `VITE_WS_URL=wss://api.frontierprotocol.app` — WebSocket base
  (`client/src/hooks/useGameSocket.ts`).

Set these in the Cloudflare Pages project env and rebuild the frontend so it
calls the Fly backend. (Also confirm `VITE_TEST_GLOBE` reads `false` before any
deploy.)

## Deploy via GitHub Actions (one-tap, no local flyctl)

For deploying without a computer (e.g. from the GitHub mobile app), use the
**`.github/workflows/fly-deploy.yml`** workflow ("Deploy to Fly"):

1. **Create a Fly deploy token** (once, from any machine with flyctl):
   `fly tokens create deploy -a frontiernext-kudbee`
2. **Add it as a repo secret**: GitHub → Settings → Secrets and variables →
   Actions → New repository secret → name `FLY_API_TOKEN`, paste the token.
3. **Run it**: Actions tab → "Deploy to Fly" → **Run workflow**. It builds the
   Dockerfile on Fly's remote builder (`flyctl deploy --remote-only`) and ships
   to `frontiernext-kudbee.fly.dev`.

The workflow is **manual-only** (`workflow_dispatch`) so nothing deploys until
you trigger it. App runtime secrets (`ALGORAND_ADMIN_MNEMONIC`,
`ALGORAND_ADMIN_ADDRESS`, `DATABASE_URL`, Redis, `ADMIN_KEY`, …) are set on the
Fly app with `fly secrets set …` (see above) — they are **not** GitHub secrets.
To make deploys automatic on merge to `main`, add a `push: { branches: [main] }`
trigger to the workflow.

## Verification done in this change (no live deploy)

- `pnpm --filter @workspace/frontier-al run build` — green (client + server).
- `pnpm deploy --prod` bundle + overlaid `dist` — server boots and resolves
  **all** externalized modules (fails only on missing real secrets, as expected).
- `docker build -t frontiernext-fly .` — green.
