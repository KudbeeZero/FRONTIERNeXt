# ENV_VARS.md — Required Environment Variables

## Backend (Fly.io)

| Variable | Purpose | Example / Notes |
|----------|---------|-----------------|
| DATABASE_URL | Neon PostgreSQL connection string | `postgres://user:pass@host/db?sslmode=require` |
| ALGORAND_ADMIN_MNEMONIC | Admin wallet mnemonic. On TestNet, both admin wallet variables may be omitted together until chain-admin work resumes in iteration 3; chain-admin features stay disabled. If either variable is set, both are required. Both are required on MainNet. | 25-word phrase |
| ALGORAND_ADMIN_ADDRESS | Admin wallet address. See `ALGORAND_ADMIN_MNEMONIC` for TestNet and MainNet requirements. | Algorand public address |
| SESSION_SECRET | HMAC key for wallet-auth session tokens (≥16 chars). **Now actively used** — if unset in production the server falls back to an ephemeral per-process key (sessions die on restart and cannot be shared across instances). Set a strong value. | random 64-char string |
| PUBLIC_BASE_URL | Fly service base URL (used for NFT metadata URLs) | `https://api.frontierprotocol.app` |
| ALGORAND_NETWORK | `testnet` or `mainnet` | `mainnet` |
| APP_ENV | Optional: `local`, `testnet` or `mainnet`. When set, it must agree with ALGORAND_NETWORK, and the database is stamped with it. Development tools need `local`. | unset (current deployments) |
| OFFICER_EVOLUTION | **Experimental officer careers** (docs/PR_OFFICER_EVOLUTION.md). Only `true` together with `APP_ENV=local` turns them on; anywhere else the setting is ignored. | unset |
| BATTLE_REPLAY_ENABLED | **Experimental** step-by-step replay of finished battles. Only `true` lets `GET /api/battlefront/battles/:id/replay` answer. Read only; changes nothing. | unset (off) |
| VITE_BATTLE_REPLAY_ENABLED | Build time. `true` shows "Step by step" on a finished battle. Needs the server switch as well. | unset (off) |
| HEALTH_CHECKS | `true` adds `GET /health/status`: ok, warn or down for each part, without any detail. See docs/BACKUPS.md. | unset (off) |
| VITE_LIVING_ARCHITECTURE_ENABLED | **Experimental**, build time. `true` draws settlements as places you can visit (Walk, on foot, subplots, officers' posts). Without it the globe is as before and none of the code is downloaded. | unset (off) |
| OFFICER_EFFECTS | `false` keeps officer careers but switches every effect on production, construction and battles off, for comparison. Only read where OFFICER_EVOLUTION is on. | unset (effects on) |
| ATOMIC_PURCHASE | `true` sells plots as one atomic group (payment, opt-in, NFT). Always on for LocalNet. Off elsewhere until tested with a real wallet. | unset |
| ASCEND_ASA_ID | **Pins the ASCEND token ASA ID.** Positive integer (the Algorand asset ID). When set, the server uses this ID directly at startup instead of doing a name-based on-chain lookup. Validated at boot by `assertChainConfig()` — invalid values (non-integer, zero, negative) fail fast. **Strongly recommended in production** to prevent accidental ASA drift on restart. | `755818217` (TestNet) |
| FREE_PURCHASES | **TestNet testing only.** `true` makes plot + commander purchases free (no ALGO/ASCEND charge, no on-chain payment). **Force-disabled on mainnet / `ECONOMY_MODE=production`** by `computeFreePurchases` — it can never make mainnet purchases free. Unset/`false` = normal paid purchases. | `true` (testnet) / unset (prod) |
| HALT_DB | **Database kill switch.** `true` halts ALL database reads/writes AND background tasks. `/api` routes return 503; `/health` stays 200. Only the literal string `"true"` activates it (unset/`false`/`1`/any-other-value = normal operation). Use to put the DB in dormant zero-data-transfer state while keeping the app live. Reversible: set to any other value or remove. | unset → normal · `true` → dormant |
| UPSTASH_REDIS_REST_URL | Upstash Redis REST URL. **Required for multi-instance**: when set, auth nonces + the enumeration/auth rate limiters are shared across instances; when unset, they fall back to per-instance memory (correct for a single instance only). Also backs world events / battle replays. | `https://....upstash.io` |
| UPSTASH_REDIS_REST_TOKEN | Upstash Redis REST token | |
| CLIENT_ORIGIN | Cloudflare Pages frontend URL for CORS | `https://frontierprotocol.app` |
| NODE_ENV | Environment flag | `production` |
| PORT | Server listen port (set in `fly.toml` `[env]`) | `5000` |
| AI_ENABLED | Enable/disable AI faction turns | `false` |
| AI_HUMAN_PROTECTION | Shield human players from AI attacks. Off unless exactly `true`. **Single source of truth (AI-02, 2026-12-25): when on, the engine's decision on a human target is `authorizeAttack` in `shared/aiGovernance.ts`, restricted to its human-protection rules: AFFILIATED_TARGET (the human joined the attacking faction), LAST_PLOT, HUMAN_COOLDOWN (30 min), LOSS_RECOVERY (60 min), NEW_PLAYER_SHIELD (48 h), OFFLINE_TARGET (no action of the player's own in 10 min; events written about them, such as a weapon strike or a held defence, do not count), PILE_ON (60 min).** Thresholds are the constitution's (`MILITARY_POLICY`), not settings. If the AI cannot read the human's record it makes no attacks on humans that turn. | `false` |
| AI_LAUNCH_ATOMIC | One authorization path and an atomic launch for AI attacks (AI-01). Off unless exactly `true`; **off means `main`'s behaviour for the AI and for humans**. When on: every AI attack (assault, raid, expedition, reconquest, counterattack, and the dev enemy tool) is judged by `authorizeAttack` (`shared/aiGovernance.ts`) before it launches; `deployAttack(action, aiLaunch)` takes the launch options as a server-only second parameter (never in `attackActionSchema`), refuses an AI attacker that has none, reads the cooldown from the locked attacker row and writes the new cooldown in the same transaction, counts the faction's and the world's in-flight battles under one advisory lock (`AI_LAUNCH_ADVISORY_KEY` 7410001001 in `server/engine/ai/atomicLaunch.ts`, taken as the first statement of an AI launch's transaction, before any row lock; humans never take it; the only `pg_advisory` key in the package; `MILITARY_POLICY.maxInFlightPerFaction` = 1, `maxInFlightGlobal` = 12) and uses the operation id as the battle id so a retried launch returns the same battle. No table, no migration. **Do not turn it on for the shared playtest stack** (it adds the one-attack-per-faction cap). | `false` |
| ~~AI_HUMAN_COOLDOWN_MIN~~ | **Retired (AI-02).** Ignored. The cooldown is `MILITARY_POLICY.humanCooldownMs` (30 min). | n/a |
| ~~AI_HUMAN_LOSS_RECOVERY_MIN~~ | **Retired (AI-02).** Ignored. Loss recovery is `MILITARY_POLICY.humanLossRecoveryMs` (60 min). | n/a |
| ~~AI_HUMAN_NEWCOMER_HOURS~~ | **Retired (AI-02).** Ignored. The new-player shield is `MILITARY_POLICY.newPlayerShieldMs` (48 h, any plot count). | n/a |
| ~~AI_HUMAN_RETALIATION_HOURS~~ | **Retired (AI-02).** Ignored. The retaliation exception no longer exists: attacking an AI faction lifts no shield. | n/a |
| AI_GOVERNANCE_SHADOW | **Shadow mode** for the candidate AI governance rules (`shared/aiGovernance.ts`). Off unless exactly `1` or `true`. When on, each AI attack and expansion is checked against the rules with real inputs and every would-be denial is counted and logged as one `[ai-governance-shadow]` JSON line (plus a summary every 10 minutes). It never blocks, delays or changes an action and writes nothing. Needs `AI_ENABLED=true` to see anything. | `false` |
| AI_GOVERNANCE_SHADOW_LOG_WINDOW_MS | Optional. Log at most one denial line per (action, faction, rule) per window, with a `suppressed` count on the next line. `0` logs every denial. Counters are always exact. | `0` |
| AI_GOVERNANCE_SHADOW_FACTS_TIMEOUT_MS | Optional. Longest the shadow waits for one human's record (faction, activity, battles) before skipping the human-only rules for that tick and counting it as unavailable. | `1500` |
| FORCE_NEW_ASA | Force new ASA creation on startup | `false` |
| ADMIN_KEY | Admin API key for privileged endpoints. **In production a missing key now FAILS CLOSED** (admin endpoints return 503) instead of granting open access. Sent via `x-admin-key` header only in prod. | random secret string |
| API_RATE_LIMIT | Coarse per-IP request ceiling across all `/api/*` (per minute). Anti-bulk-scrape / DoS backstop. | `1000` (default) |
| ENUMERATION_RATE_LIMIT | Strict per-IP limit (per minute) on ID/address-enumerable read endpoints (`/api/game/parcel/:id`, `/api/game/player/:id`, `/api/game/player-by-address/:address`, `/api/parcels/attackable`, etc.). Primary defense against scraping off-chain economic data. **Redis-backed** when Upstash is configured (shared across instances). | `90` (default) |
| AUTH_RATE_LIMIT | Per-IP limit (per minute) on `/api/auth/*` (nonce/verify). Blunts auth spam / signature-guessing. **Redis-backed** when Upstash is configured. | `20` (default) |
| ACTIONS_RATE_LIMIT | Per-IP limit (per minute) on `/api/actions/*` mutating game actions. | `60` (default) |
| ACTION_NONCE_TTL_MS | Age after which an `action_nonces` idempotency row is reaped by the periodic prune. Replay protection lasts this long, so it MUST exceed the legitimate retry window; normal play uses a fresh nonce per action and never relies on an older one. Floor `600000` (10 min — kept well above max request duration so the prune can never reap a still-in-flight claim). | `86400000` (24h default) |
| ACTION_NONCE_PRUNE_INTERVAL_MS | How often the server prunes expired `action_nonces` rows. Best-effort; failures never affect request handling. Floor `60000` (1 min). | `3600000` (hourly default) |
| PURCHASE_INTENT_TIMEOUT_MS | Age after which a still-pending `purchase_intent` (`submitting`/`confirmed`/`inventory_syncing`) is auto-flipped to `timeout`. PURELY off-chain telemetry — never touches payment/wallet/chain/NFT/settlement; the duplicate guard keys off `redeemed_payments`, not intents. Generous default so a legitimately slow buyer NFT opt-in is not timed out. Floor `60000` (1 min). | `604800000` (7d default) |
| PURCHASE_INTENT_REAP_INTERVAL_MS | How often the stale-purchase-intent reaper runs. Best-effort and `unref`'d; a failed run never throws or crashes the server. Floor `60000` (1 min). | `3600000` (hourly default) |
| BATTLE_TICK_INTERVAL_MS | Cadence of the `battle_tick` WS broadcast (the server's active-battle set, so clients drop resolved battles promptly). Gated — no work/broadcast when no clients are connected or no battles are active. Floor `250`. | `1000` (1s default) |
| BATTLE_RESOLVE_INTERVAL_MS | How often the battle auto-resolver polls for due battles (`resolveBattles`). **Player-felt:** a battle resolves up to one interval after its countdown reaches 0:00. Lower = snappier resolution but more frequent DB queries. Floor `1000` (1s) to protect the DB. | `5000` (5s default) |
| ADVICE_RATE_LIMIT | Per-IP limit (per minute) on the LLM terraform-advice **and** plot terminal-brief endpoints (they share one limiter). | `30` (default) |
| ANTHROPIC_API_KEY | **Optional.** Anthropic key enabling the LLM paths of the terraform advisor **and** the plot-select Tactical AI Terminal (`GET /api/plots/:plotId/terminal-brief`). If unset, both fall back to deterministic heuristics — no network call is made. On Fly.io: `fly secrets set ANTHROPIC_API_KEY=...`. Never commit a real key. | _(unset → heuristic)_ |
| ADVISOR_MODEL | **Optional.** Model override for the terraform advisor. | `claude-haiku-4-5-20251001` (default) |
| PLOT_TERMINAL_MODEL | **Optional.** Model override for the plot terminal briefing. | `claude-haiku-4-5-20251001` (default) |
| WAITLIST_RATE_LIMIT | Per-IP limit (per minute) on `POST /api/waitlist/join` (optional faction-select early-access signup). Signups persist to Upstash Redis when configured, else per-instance memory. No funds. | `12` (default) |
| WALLET_AUTH_REQUIRED | Enforce wallet-signature auth on all mutating game endpoints. **Defaults to ON** (any value except `false`). Set to `false` ONLY during a split-host rollout window where the new client is not yet deployed, then flip back. | `true` (default) |
| WELCOME_BONUS_SYBIL_CHECK | Gate the 500 FRONTIER welcome bonus behind an on-chain minimum-balance check (anti-Sybil). **Defaults to ON**; set `false` to disable. | `true` (default) |
| WELCOME_BONUS_MIN_ALGO | Minimum wallet ALGO balance required to claim the welcome bonus. `0` disables the balance gate. | `1` (default) |
| ALGOD_URL | Custom Algorand node URL (optional, defaults to algonode) | `https://mainnet-api.algonode.cloud` |
| INDEXER_URL | Custom Algorand indexer URL (optional, defaults to algonode) | `https://mainnet-idx.algonode.cloud` |
| ALGOD_TOKEN | Algorand node API token (optional) | |
| INDEXER_TOKEN | Algorand indexer API token (optional) | |
| DEV_LOGIN_ENABLED | **TestNet dev tool.** `true` enables `POST /api/dev/quick-auth`, which signs a request in as a persistent test player **without a wallet/signature** (for testing battles + recording video). **Fail-closed** — any other value (unset/`false`/`1`) returns 403. **Never enable on mainnet.** Pair with `VITE_DEV_MODE=true` so the landing button shows. | `true` (testnet) / unset (prod) |
| DEV_LOGIN_ADDRESS | The address the dev/test player is bound to. Defaults to a **non-wallet sentinel** (`DEV-TEST-COMMANDER`) which cannot move real funds. Override only if you knowingly want a real wallet identity. | unset (sentinel) |
| DEV_ENEMY_TOOL | **Local dev tool, off by default.** Exactly `1` or `true` enables `POST /api/dev/tools/enemy` (the dev panel buttons "Enemy moves nearby" and "Enemy attacks me"); anything else, or unset, answers 404 like every disabled dev route. It exists only where the dev panel does (local stack: `APP_ENV=local`, LocalNet, loopback database). A strike never credits the faction (it pays from its own stock) and is authorized by `authorizeAttack` (human protection on, Officer rule off) from the target's record at the moment of the strike; a refusal returns HTTP 409 with the rule that failed and launches nothing. An allowed strike writes the normal battle and attack event plus an `ai_action` event marked `[dev tool]`. **Never set outside a local stack.** | unset |
| TERRITORY_MAP_SHARED | **Off by default.** Exactly `true` lets one database read of `GET /api/territory-map` answer every client until anything in the database changes. Each request still makes one small check, so an answer is never out of date, also with several servers. | unset |
| CONTINUUM_LOCAL_LAB | **Local research page, off by default.** Exactly `true` serves the read-only Continuum Lab (`GET /api/dev/continuum/*`, page `/lab/continuum`), and only with `APP_ENV=local`, `NODE_ENV` not `production` and a loopback request; otherwise every lab path answers 404. It has no compute endpoint and touches no database or chain. **Never set outside a local stack.** | unset |
| CONTINUUM_LAB_RUNS_DIR | Local lab only: folder of recorded runs, outside the repository. Its manifest must be one of the trusted ones in `server/continuumLab/recordedRuns.ts`; otherwise, or when unset, only the labelled TEST FIXTURE runs are served. | unset |
| CONTINUUM_LAB_PORT | Local lab only: port of the standalone preview (`script/continuum-lab-preview.ts`, 127.0.0.1). Port 5000 is refused. | 5110 |
| CONTINUUM_SHADOW | **Local research program, off by default.** Exactly `true` lets `script/continuum-shadow.ts` start: a synthetic territory on its own throwaway PostgreSQL, settled by the game's code and watched by the external engine. Also needs `CONTINUUM_LOCAL_LAB=true` and `APP_ENV=local`. The game server ignores it and has no such route. | unset |
| CONTINUUM_SHADOW_QUIET | Shadow program only: number of quiet synthetic bases to add (0 to 20000), for measurements. | 0 |
| CONTINUUM_SHADOW_STOP_ON_STDIN | Shadow program only: `true` stops it cleanly when its standard input closes, for scripts that start it. | unset |
| CONTINUUM_LAB_API | Local Vite only: where `/api/dev/continuum` is proxied, e.g. `http://127.0.0.1:5112`. | the game server |
| CONTINUUM_ENGINE_DIR | Offline recorder only (`script/continuum-lab-record.ts`): folder of the external engine, outside the repository. The server never reads it. | unset (runs are UNAVAILABLE) |
| CONTINUUM_ENGINE_ENTRY | Offline recorder only: entry file inside `CONTINUUM_ENGINE_DIR`. | run-lab.mjs |

## Frontend (Cloudflare Pages)

| Variable | Purpose | Must be prefixed VITE_ |
|----------|---------|------------------------|
| VITE_API_URL | Backend REST origin. **Optional since 2026-07-06**: when unset, resolved at runtime (`lib/backendOrigin.ts`) — same-origin on localhost/`*.fly.dev`, Fly backend (`https://frontiernext.fly.dev`) on any backend-less host (frontierprotocol.app, Pages previews). | `https://frontiernext.fly.dev` |
| VITE_WS_URL | WebSocket endpoint base URL. **Optional since 2026-07-06**: same runtime fallback as VITE_API_URL (Fly `wss://` on backend-less hosts). | `wss://frontiernext.fly.dev` |
| VITE_GAME_URL | Where the landing's "Enter Game" CTA navigates. Defaults to `/game` on the **current origin** (since 2026-07-06 the game runs on the branded host too — API/WS reach Fly cross-origin). Set only to force another destination. | unset |
| VITE_ALGOD_URL | Algorand node URL override (optional, defaults to testnet algonode) | `https://mainnet-api.algonode.cloud` |
| VITE_INDEXER_URL | Algorand indexer URL override (optional, defaults to testnet algonode) | `https://mainnet-idx.algonode.cloud` |
| VITE_DEV_MODE | **TestNet dev tool.** `true` shows the amber **"⚙ Dev / Test Mode"** button on the landing page, which enters the game as a test player with no wallet (calls `DEV_LOGIN_ENABLED`-gated `/api/dev/quick-auth`). Unset on mainnet. | `true` (testnet) / unset (prod) |
| VITE_DEV_AUTOLOGIN | **Local iteration tool ONLY — zero-click.** `true` makes the landing page run the dev quick-auth on load and enter the game with **no button click**. Triple-gated: requires `VITE_DEV_MODE=true` too AND the server's `DEV_LOGIN_ENABLED`. **Do NOT set this in any deployed environment (`fly.toml` or otherwise)** — it hijacks every visitor, including ones with a real wallet, into the shared non-spendable dev/test identity (fixed 2026-07-06 after it broke real-wallet login/sign-out/purchases in production). Use it only as a local env var for fast local dev. | unset everywhere except a local shell |

## Flags

- **CLIENT_ORIGIN**: comma-separated allowed origins for CORS on the Fly backend. Verified live
  2026-07-06: `https://frontierprotocol.app` is allowed (probe returned the correct
  `Access-Control-Allow-*` headers). Must also include any Pages preview origins you test from.
- **VITE_WS_URL / VITE_API_URL**: optional — runtime fallback covers the branded host (above).
- **VITE_GAME_URL**: leave unset everywhere; the game stays on the origin the player is on.
  (The pre-2026-07-06 cross-origin jump to fly.dev dropped localStorage — auth token + wallet
  pairings — causing forced re-connects and the multi-popup WalletConnect storm.)
- **VITE_ALGOD_URL / VITE_INDEXER_URL**: Currently default to testnet URLs; must be overridden for mainnet
- **SESSION_SECRET**: Listed as required in chain config validation but session middleware is not currently initialized — verify if sessions are needed before go-live
- **AI_ENABLED**: Should be `false` for initial multiplayer launch
- All switches with their safe defaults: [docs/FEATURE_FLAGS.md](../../docs/FEATURE_FLAGS.md)

---

## Replit Secrets Panel

When importing this project into Replit, add the following via **Tools → Secrets**:

### Required (App will not start without these)

| Secret Key | Where to get it |
|------------|----------------|
| `DATABASE_URL` | Replit Database tab → copy Connection URL |
| `ALGORAND_ADMIN_MNEMONIC` | Your admin Algorand wallet 25-word phrase |
| `ALGORAND_ADMIN_ADDRESS` | Corresponding admin wallet public address |
| `SESSION_SECRET` | Generate: `openssl rand -hex 32` |
| `PUBLIC_BASE_URL` | Your Replit app URL e.g. `https://yourapp.replit.app` |
| `ALGORAND_NETWORK` | `testnet` (testing) or `mainnet` (live launch) |

### Required for Mainnet (add when switching to mainnet)

| Secret Key | Value |
|------------|-------|
| `ALGOD_URL` | `https://mainnet-api.algonode.cloud` |
| `INDEXER_URL` | `https://mainnet-idx.algonode.cloud` |
| `VITE_ALGOD_URL` | `https://mainnet-api.algonode.cloud` |
| `VITE_INDEXER_URL` | `https://mainnet-idx.algonode.cloud` |

### Optional but Recommended

| Secret Key | Purpose |
|------------|---------|
| `UPSTASH_REDIS_REST_URL` | Redis caching (fallback to in-memory if absent) |
| `UPSTASH_REDIS_REST_TOKEN` | Redis auth token |
| `CLIENT_ORIGIN` | CORS origin if frontend is on a different domain |
| `ADMIN_KEY` | Random secret for admin-only API endpoints |
| `AI_ENABLED` | `false` to disable AI factions on launch |
| `VITE_WS_URL` | WebSocket URL if frontend/backend on different domains |

---

## Mainnet Toggle Checklist

To switch from testnet → mainnet, update or add the following secrets:

```
ALGORAND_NETWORK=mainnet
ALGOD_URL=https://mainnet-api.algonode.cloud
INDEXER_URL=https://mainnet-idx.algonode.cloud
VITE_ALGOD_URL=https://mainnet-api.algonode.cloud
VITE_INDEXER_URL=https://mainnet-idx.algonode.cloud
ASCEND_ASA_ID=<existing MainNet ASCEND asset ID>
ALGORAND_ADMIN_MNEMONIC=<mainnet wallet 25-word phrase>
ALGORAND_ADMIN_ADDRESS=<mainnet wallet public address>
```

**Never create a new ASCEND ASA on MainNet.** Configure the existing asset ID above. The server refuses MainNet creation, including when a force-new flag is set.

**TestNet first-run only (ASA creation):**
```
FORCE_NEW_ASA=true
```

After the first successful TestNet startup, record the new ASA ID from server logs, then:
- Set `FORCE_NEW_ASA=false` (or remove it)
- Update ASA IDs in `replit.md`
- Fund the admin wallet with at least 5 ALGO before first run (covers ASA creation fees)

The disposable LocalNet bootstraps its first ASCEND ASA automatically and reuses it on later starts.

## Object storage (optional, off by default)

`OBJECT_STORE`, `OBJECT_STORE_*`, `ASSET_ORIGIN` and `ASSET_MANIFEST` are described in [docs/OBJECT_STORAGE.md](docs/OBJECT_STORAGE.md). `OBJECT_STORE_KEY_ID` and `OBJECT_STORE_SECRET` are server secrets.
