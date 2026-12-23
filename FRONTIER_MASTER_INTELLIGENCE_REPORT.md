# FRONTIER MASTER INTELLIGENCE REPORT

> Strategic audit of the FRONTIERNeXt repository — produced by a read-only codebase investigation.  
> No code was modified. No commits, branches, or deploys were made. No mnemonics or private keys were exposed.  
> Source of truth: working tree at commit `ea1c20bf9f87cdbde82f66bbcd068897979e18ea`, branch `feat/living-territory`.

---

## 1. Executive Summary

FRONTIERNeXt is a pnpm monorepo whose flagship is **FRONTIER-AL** (`artifacts/frontier-al/`): a persistent, blockchain-backed, 3D globe strategy game on Algorand TestNet. Players claim plots on a rotating 21,000-planet sphere (8 biomes, Fibonacci sphere), battle four autonomous AI factions (NEXUS-7, KRONOS, VANGUARD, SPECTRE), mint ARC-3 plot NFTs and weapon NFTs, and earn/claim the ASCEND token (ASA). The server is Express + Drizzle ORM + PostgreSQL; the client is React 18 + Vite + Three.js/R3F. Deploys target Fly.io (backend) and Cloudflare Pages (frontend). CI gates on `pnpm typecheck && pnpm test && pnpm build`, with a deterministic game-math coverage gate (≥80% lines on the curated core).

**Status:** Functionally playable locally on TestNet, but production is currently degraded — Fly.io org suspended for non-payment, `HALT_DB=true` in `fly.toml`, and several funds-path safety gaps remain open. The repo carries heavy process/agent infrastructure (Session Relay Protocol, `/ship`, gates, Kestra flows, 75+ session notes) that is mature but adds ceremony. No mainnet activity occurs today; `ALGORAND_NETWORK=testnet` and dev flags (`VITE_DEV_MODE`, `DEV_LOGIN_ENABLED`, `FREE_PURCHASES`) ship `'true'` in production `fly.toml` by deliberate design for TestNet playtesting, with M3-4 as the exit path.

---

## 2. Project Status

| Dimension | State | Evidence |
|---|---|---|
| Branch | `feat/living-territory` (ahead of `origin/main` `ea1c20b`) | `git branch --show-current`, `git log` |
| Uncommitted changes | `.gitignore`, `artifacts/frontier-al/package.json`, `server/db-schema.ts`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` | `git status --short` |
| Untracked | `.kilo/`, `artifacts/frontier-al/migrations/0017_living_territory.sql`, `server/territory/`, `shared/territory.ts`, `shared/territory.spec.ts`, `dots-before-after.png`, `globe-before-after.png`, `ops/localnet/` | `git status --short` |
| Modified (unstaged) | `ops/localnet/run-node.sh` | `git status --short` |
| Working tree clean? | No — 5 modified, 1 staged-modify, 8 untracked entries | `git status` |
| Last merged PRs | #297 (faction/weapon NFT pictures), #296 (server-time war room, admin link, loading screen) | `docs/HANDOFF.md` |
| CI gate | `check → test:server → coverage:server → test` | `.github/workflows/ci.yml` (referenced in CLAUDE.md) |
| Last green server tests | 244/244 | CLAUDE.md |
| Production URL | `frontiernext.fly.dev` — did not respond (org suspended) | `docs/HANDOFF.md` |
| Fly invoice | Overdue; org suspended for non-payment | `docs/HANDOFF.md` |
| Exposed token | GitHub token from PR #278 in git history — compromised, rotate required | `docs/HANDOFF.md` |

### Current branch work: Living Territory
`feat/living-territory` adds territory rules, storage, and service for "Living Territory" (untracked files: `server/territory/`, `shared/territory.ts`, `shared/territory.spec.ts`, migration `0017_living_territory.sql`). This is in-flight, uncommitted work — not yet on `main`.

---

## 3. Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                         CLIENT  (React 18 + Vite + R3F + Three.js)  │
│  artifacts/frontier-al/client/                                      │
│  ├── App.tsx                                    shell + routing     │
│  ├── pages/game.tsx                             main gameplay view  │
│  ├── pages/landing.tsx                          landing page        │
│  ├── components/game/PlanetGlobe.tsx            R3F globe orchestrator│
│  ├── components/game/globe/GlobeParcels.tsx     21k-plot InstancedMesh│
│  ├── components/game/globe/GlobeTerrain.tsx     biome terrain       │
│  ├── components/game/CommTerminal.tsx           chat/terminal       │
│  ├── lib/algorand.ts                            algod/indexer, signer │
│  ├── lib/walletManager.ts                       Pera/Lute connectors  │
│  └── public/nft/biomes/*.png                    biome wallet images   │
└─────────────────────────────────────────────────────────────────────┘
                              HTTPS / WS
                              (localhost:3000 ↔ :5000)
┌─────────────────────────────────────────────────────────────────────┐
│                         SERVER  (Express 5 + ws + Drizzle + Postgres)│
│  artifacts/frontier-al/server/                                      │
│  ├── index.ts                         boot, env validation, middleware│
│  ├── routes.ts                        ~1100+ lines, all API routes   │
│  ├── wsServer.ts                      WS broadcast (1500ms flush)    │
│  ├── security.ts, auth.ts             guards, wallet-sig auth        │
│  ├── storage.ts / db.ts / mem.ts      dual storage (Postgres + mem)  │
│  ├── storage/game-rules.ts            deterministic game rules       │
│  ├── storage/ai-engine.ts             AI faction turn loop           │
│  ├── services/chain/                  algod, ASA, land, weapon, delivery│
│  ├── engine/battle/resolve.ts         deterministic battle (mulberry32)│
│  ├── engine/{ai,battle,markets,narrative,season}                   │
│  └── db-schema.ts                     Drizzle table definitions      │
└─────────────────────────────────────────────────────────────────────┘
                              Algorand TestNet (algonode indexer/algod)
┌─────────────────────────────────────────────────────────────────────┐
│                         SHARED  (Zod + types + economy config)      │
│  artifacts/frontier-al/shared/                                      │
│  ├── schema.ts                        Zod schemas + game types       │
│  ├── economy-config.ts                economy mode + pricing         │
│  ├── battle-sequence.ts               battle cinematic sequence      │
│  ├── combatProfile.ts                 combat profiling               │
│  └── weapons/                         42-weapon catalog              │
└─────────────────────────────────────────────────────────────────────┘
```

### Repo map (monorepo)
```
FRONTIERNeXt/
├── apps/aether-journey/          @workspace/aether-journey — story prologue (Vite+React+three.js, ElevenLabs)
├── artifacts/
│   ├── frontier-al/              @workspace/frontier-al — THE GAME (client/server/shared)
│   ├── api-server/               shared API infrastructure
│   └── mockup-sandbox/           prototyping (excluded from aggregate typecheck)
├── lib/api-client-react/         generated React Query hooks
├── lib/api-spec/                 OpenAPI spec + orval codegen
├── lib/api-zod/                  Zod validation schemas
├── lib/db/                       Drizzle ORM + Postgres config
├── scripts/                      build & utility scripts
├── ops/kestra/                   Kestra workflow defs (health/uptime/routing — never mainnet)
├── docs/                         chat-loop protocol, mainnet flow, agent chain-of-authority, audits
├── night-reports/ · session-notes/ dated run logs
├── CLAUDE.md                     Session Relay Protocol + HARD RULES
├── LOCAL_DEV.md                  desktop dev setup
├── fly.toml                      Fly.io deploy config
└── Dockerfile                    multi-stage node:22-slim build + runtime
```

---

## 4. Technology Inventory

| Layer | Technology | Version / Pin |
|---|---|---|
| Runtime | Node.js | 22.x (engines), CI uses 22, Replit runtime 24 |
| Package manager | pnpm | 10.33.0 (pinned in CI + preinstall hook) |
| Language | TypeScript | ~5.9.3 |
| Client framework | React | 19.1.0 (pinned, Expo constraint) |
| Client build | Vite | ^7.3.2 (catalog) |
| Styling | Tailwind CSS | ^4.1.14 (catalog) |
| 3D | Three.js + @react-three/fiber | code-split |
| State/data | @tanstack/react-query | ^5.90.21 |
| Routing | wouter | ^3.3.5 |
| Validation | zod | ^3.25.76 |
| Server framework | Express | 5 |
| WebSocket | ws | — |
| ORM | Drizzle ORM | ^0.45.2 (catalog) |
| Database | PostgreSQL | (Drizzle, local + Fly Postgres) |
| Tests | vitest | — |
| Blockchain SDK | algosdk | (Algorand TestNet) |
| RNG | mulberry32 | deterministic seed |
| Container | Docker | node:22-slim multi-stage |
| Deploy platform | Fly.io (backend) + Cloudflare Pages (frontend) | — |
| CI | GitHub Actions | `.github/workflows/ci.yml` |
| Workflow engine | Kestra | `ops/kestra/` |

### Supply-chain guard
`pnpm-workspace.yaml` sets `minimumReleaseAge: 1440` (1 day) — new npm package versions must age ≥1 day before install. `autoInstallPeers: false`. Platform overrides strip non-linux/win32 esbuild binaries (deploys are linux-x64; win32 kept for Windows dev).

---

## 5. Feature Status Matrix

| Feature | Status | Notes |
|---|---|---|
| 21,000-plot Fibonacci-sphere globe | Implemented | 8 biomes, InstancedMesh rendering |
| Plot claiming / purchase | Implemented | Mints ARC-3 NFT into admin custody; buyer opts in + claims |
| ASCEND token (ASA) | Implemented | TestNet ASA, batched atomic transfers, clawback support |
| Four AI factions | Implemented | NEXUS-7, KRONOS, VANGUARD, SPECTRE; autonomous expansion |
| Deterministic battle engine | Implemented | mulberry32 RNG, proof endpoint `/api/battle/:id/proof` |
| Weapon system (42 catalog) | Partially implemented | Cosmetic/stat-only; damage never settles to plots (Phase 8 W1) |
| Loadout system | Persisted but unused | `fireWeapon` fires by `specId`, never consults loadout |
| Wallet auth (signature) | Implemented | `/api/auth/nonce`, `/api/auth/verify` |
| Dev/test no-wallet mode | Enabled in prod | `VITE_DEV_MODE=true`, `DEV_LOGIN_ENABLED=true`, `FREE_PURCHASES=true` |
| WebSocket live updates | Implemented | 1500ms flush interval |
| AI faction turns | Implemented | Reconquest loop in `ai-engine.ts` |
| Season manager | Implemented | `engine/season/` |
| Markets engine | Implemented | treasury split, 70/30 sub-parcel split |
| Sub-parcel purchase/upgrade | DB-only | No on-chain mint; detached note txns (likely broken under algosdk v3) |
| Weapon NFT mint | Partial | 503 without `PUBLIC_BASE_URL`; `nftAssetId` Phase-2 |
| P2P marketplace | Missing | Planned Phase 11 |
| Mission Control dashboard | Built but unlinked | `/admin` dashboard exists, no nav link |
| Mainnet readiness | Not ready | TestNet only; `/mainnet-gate` + `algo-auditor` required first |

---

## 6. ER Diagram (simplified)

```
players ──< plot_nfts          (one player owns many plots)
players ──< battles            (battles have attacker/defender players)
players ──< commander_nfts
players ──< weapon_nfts

plots  ──< plot_nfts           (each plot → one NFT)
plots  ──< sub_parcels         (plot → many sub-parcels, DB-only)
plots  ──< battles             (battles occur at a plot)
plots  ──< upgrades            (plot → upgrades, detached notes)

battles ──< battle_events      (battle → events, deterministic)
weapons ──< weapon_nfts        (weapon catalog → player weapons)

ASA (ASCEND) ──< transfers     (batched atomic ALGO/ASCEND transfers)
mint_idempotency ──< plots     (idempotency keys on plot mints)
```

Core tables (from `server/db-schema.ts` + `shared/schema.ts`): `players`, `plot_nfts`, `mint_idempotency`, `battles`, `battle_events`, `sub_parcels`, `upgrades`, `commander_nfts`, `weapon_nfts`, `weapons` (catalog), `factions`, `faction_territory`, `seasons`, `treasury`, `market_claims`, `wallet_sessions`, `nonce_store`.

---

## 7. API Inventory

Key route groups (from `server/routes.ts`, ~1100+ lines):

**Auth:** `POST /api/auth/nonce`, `POST /api/auth/verify` (wallet-signature flow)

**Plots/land:** `GET /api/plots`, `POST /api/plots/purchase`, `GET /api/nft/metadata/:plotId` (ARC-3 dynamic), `POST /api/nft/deliver/:plotId` (claim, opt-in gated)

**ASCEND/token:** `POST /api/ascend/claim`, `POST /api/ascend/transfer` (batched atomic)

**Battles:** `POST /api/battles`, `GET /api/battle/:id`, `GET /api/battle/:id/proof` (provably fair)

**Weapons:** `GET /api/weapons`, `POST /api/weapons/fire`, `POST /api/weapons/loadout` (persisted, unused), `GET /api/weapons/catalog`

**AI/factions:** `GET /api/factions`, `GET /api/ai/turn`, `POST /api/ai/reconquest`

**Markets/economy:** `GET /api/markets`, `POST /api/markets/claim`, `GET /api/economy/state`

**Admin/ops:** `GET /api/admin/*`, `POST /api/dev/quick-auth` (dev login, fail-closed)

**Health:** `GET /health` (responds 200 even under HALT_DB)

Security: route ownership, idempotency guards, rate limiting, `requireAdminKey`, `AI_ENABLED` pattern.

---

## 8. Blockchain Architecture

- **Network:** Algorand TestNet (`ALGORAND_NETWORK=testnet`), algonode algod/indexer endpoints
- **Admin account:** derived from mnemonic at boot (`services/chain/client.ts`), holds plots/weapons in custody until buyer opts in
- **ASCEND ASA:** ASA on TestNet; conflicting IDs in docs — `764083761` (README badge, HANDOFF) vs `755818217` (CLAUDE.md); neither pinned as `ASCEND_ASA_ID` env; name-lookup fallback used
- **Plot NFTs:** ARC-3 1-of-1 ASA, minted into admin custody, dynamic ARC-3 metadata (`routes.ts:864,929`), biome PNG wallet images (`client/public/nft/biomes/`, all 8)
- **Claim flow:** wallet opt-in to plot ASA → `POST /api/nft/deliver/:plotId` (ownership-gated)
- **ASCEND claim:** opt-in gate + batched atomic transfers (`asa.ts:277`)
- **Weapon NFTs:** partial — 503 without `PUBLIC_BASE_URL`, `nftAssetId` Phase-2
- **Sub-parcels/upgrades:** DB-only; detached admin self-transfer note txns (fire-and-forget, likely broken under algosdk v3 `Address`-vs-string bug in `upgrades.ts`)
- **Custody model:** admin holds NFT until buyer opts in + calls deliver; no atomic delivery/rollback — a paid purchase whose background mint fails leaves ALGO consumed, no NFT, no refund, no retry (recovery is manual)
- **Idempotency:** `mint_idempotency` table, batched game-action queue (max 16 txn, 5s window), serialized wallet signer lock
- **Payment verification:** `verifyAlgoPayment` indexer lookup (gated on `FREE_PURCHASES=false`)

---

## 9. Tactical Commander Architecture Proposal

*(This section proposes a Tactical Commander layer — a server-side agent/orchestrator that plans and executes multi-step game actions atomically. It is a proposal, not implemented.)*

**Problem:** Today's action model is request/response — each HTTP/WS action is isolated. Complex commander operations (e.g., "conquer plot X, then deploy weapon Y, then claim ASCEND") require client-side orchestration across multiple round trips, with no atomicity, retry, or rollback across the boundary.

**Proposed design:**
- `server/engine/commander/` — commander session per player; accepts a "plan" (ordered list of game actions), validates preconditions up front, executes sequentially with per-step idempotency keys, and records a commander log (append-only).
- `server/services/commander/executor.ts` — executes each step against existing storage (db.ts/mem.ts) and chain services; on failure, halts and records the failed step + compensating actions (refund-or-retry for funds paths).
- `server/services/commander/planner.ts` — optional client-submitted plan validation (dry-run) before execution.
- API: `POST /api/commander/plan` (validate), `POST /api/commander/execute` (run), `GET /api/commander/:sessionId/log` (audit trail).
- Guards: all funds steps route through existing `/mainnet-gate`-guarded endpoints; commander never introduces new write paths beyond reusing existing guarded endpoints.
- Tests: fails-before/passes-after per step; deterministic RNG seed recorded in commander log for replay.

**Risks:** adds stateful server sessions (sticky sessions / Redis backend needed for horizontal scale); increases surface for funds bugs — must be behind `/security-pass` before any funds step.

---

## 10. Local Dev Readiness

**Prerequisites:** Node 22, pnpm 10.33.0, PostgreSQL (local), Algorand TestNet access (algonode), `PUBLIC_BASE_URL` for weapon NFT metadata.

**Setup:** `LOCAL_DEV.md` — clone → install → Postgres → run → test. Root: `pnpm install`. Frontier-al: `pnpm --filter @workspace/frontier-al run dev` (server `:5000` + client `:3000`).

**Known dev issues (from HANDOFF.md):**
- `pnpm dev` reload-loops (HMR socket)
- No Windows native binaries for some deps
- `reusePort` fails on Windows
- `VITE_TEST_GLOBE` must read `false` before deploy

**DB:** migrations `0000`–`0016` applied pre-deploy; `0017_living_territory.sql` is untracked in-flight on `feat/living-territory`.

**Typecheck/test:** `pnpm run typecheck` (root), `pnpm --filter @workspace/frontier-al run check` (game), `test:server` (244/244 last green), `coverage:server` (≥80% curated core gate).

---

## 11. UI/UX Findings

| ID | Issue | Location | Severity |
|---|---|---|---|
| U1 | `/university` missing `WalletProvider` wrapper | `App.tsx:84-86` | Low — doc says deliberate (wallet-free page) |
| U2 | Dead `BottomNav.tsx` (superseded by `HudShell.tsx`) | — | Low — cleanup |
| U3 | Armory UX: currency mislabeled "FR"→"ASCEND", hidden upgrade price, inverted radius, desktop-rail grid squeeze (`sm:grid-cols-2` viewport breakpoint vs. mount-context width) | `ArmoryPanel.tsx:253` | Medium — container-query fix needed |
| U4 | `WarRoomPanel.tsx:29,154` uses `Date.now()` vs server-relative timestamps (clock drift) | `WarRoomPanel.tsx` | Medium — fix to `serverNow()` |
| U5 | `/admin` dashboard built but unlinked from any nav | — | Low |
| U6 | `index.html` shows blank `#root` until React mounts | `index.html` | Low — add inline loading state |
| G1 | No RTS touch vocabulary (drag-box multi-select, long-press deselect) on globe | `GlobeParcels.tsx` | Medium — future need |
| G2 | No WebGL context-loss / `visibilitychange` handler — globe may freeze on mobile backgrounding | client R3F `Canvas` wrapper | Medium — reproduce on device first |
| — | Plot dots: unclaimed dots one colour; biome colours contradicted painted map | fixed in #292 | Resolved locally |
| — | Missile impact UX: pop-up for plot owner, damage settled on arrival not launch | fixed #289/#291 | Resolved locally |

---

## 12. Multiplayer Scalability

- **WebSocket:** `wsServer.ts` broadcasts with 1500ms flush interval — coarse, may lag under high concurrency; no presence/room sharding evident.
- **Storage:** dual `db.ts` (Postgres) + `mem.ts` (in-memory) — memory storage not suitable for multiplayer scale; divergence risk between the two (HARD RULE: do not unify).
- **AI turns:** `ai-engine.ts` reconquest loop — runs server-side; compute cost scales with faction count × plot count.
- **Battle resolution:** deterministic, seed-based — cheap to compute, but cinematic playback (strike → impact → capture) is client-side Three.js.
- **Horizontal scaling:** Fly.io `shared-cpu-2x`, 1GB memory, `min_machines_running = 1`, `auto_stop_machines = off`, `auto_start_machines = false`. Single machine — no autoscaling beyond manual. WS connections stick to one machine; no Redis pub/sub for multi-machine WS fanout evident.
- **Database:** Fly Postgres (presumably) — connection pooling not evident in code review; Drizzle default pool.
- **Rate limiting:** `rateLimitStore.ts` exists; middleware-binding coverage test needed (M1-6).
- **Bottlenecks:** globe renders 21k InstancedMesh plots — fine for desktop, mobile untested (G2 context-loss risk).

---

## 13. Economy Assessment

**Economy config** (`shared/economy-config.ts`): `ECONOMY_MODE` (testing/production), `FREE_PURCHASES` toggle, pricing constants. `computeFreePurchases` force-disables free purchases on mainnet/`ECONOMY_MODE=production` — safe-by-default.

**Faucets:** welcome bonus (500 ASCEND, `grantWelcomeBonus` at `routes.ts:444` — non-atomic double-enqueue bug, M1-1), plot claims, battle rewards.

**Sinks:** plot purchases, weapon purchases/upgrades, market claims, sub-parcel 70/30 treasury split.

**Treasury:** centralized, 70/30 split on sub-parcel transactions.

**Risks:**
- `placeBet` non-atomic double-credit (`db.ts:3216`, M1-2)
- `grantWelcomeBonus` concurrent double-enqueue (`routes.ts:444`, M1-1)
- No atomic delivery/rollback on paid purchases — ALGO consumed, no NFT, no refund (manual recovery)
- ASCEND ASA ID not pinned (conflicting docs: 764083761 vs 755818217)
- Weapon NFT mint 503 without `PUBLIC_BASE_URL`
- Sub-parcel upgrades detached note txns likely broken under algosdk v3
- Metadata/images mutable + centrally hosted (no IPFS, no integrity hash) — host outage breaks all NFT art

**Monetization thesis:** primary sales (plots/commanders/weapons in ALGO), ASCEND sinks, marketplace fee (Phase 11), season passes — modeled in ECONOMICS/TOKENOMICS but no priced launch funnel model or owner revenue targets (Phase 22).

---

## 14. Defensive Engineering

### Security strengths
- Centralized guards: `security.ts`, `auth.ts`, `rateLimitStore.ts`, `idempotencyGuard.ts`, `routeOwnership.ts`, `stateScope.ts` (each with `*.spec.ts`)
- Wallet-signature auth (nonce/challenge)
- Idempotency keys on plot mints
- `computeFreePurchases` mainnet fail-closed
- `HALT_DB` database kill switch
- `AI_ENABLED` pattern for agent write gating
- `requireAdminKey` for admin routes
- Deterministic battle + proof endpoint (provably fair)
- Supply-chain: `minimumReleaseAge: 1440`, platform overrides

### Security concerns / open items
| ID | Issue | Location | Gate |
|---|---|---|---|
| SEV1 | Exposed GitHub token from PR #278 in git history | git history | Rotate token (owner action) |
| — | `VITE_DEV_MODE` + `DEV_LOGIN_ENABLED` ship `'true'` in prod `fly.toml` | `fly.toml:17,33` | Deliberate TestNet; M3-4 exit |
| — | `FREE_PURCHASES = 'true'` in prod | `fly.toml:38` | TestNet only; force-disabled on mainnet |
| — | No atomic delivery/rollback on paid purchase | `routes.ts:2084-2098` | Mint-retry worker (M1-5) |
| — | `placeBet` non-atomic double-credit | `db.ts:3216` | `FOR UPDATE` (M1-2) |
| — | `grantWelcomeBonus` double-enqueue | `routes.ts:444` | Atomic `UPDATE…RETURNING` (M1-1) |
| — | ASCEND ASA ID not pinned; conflicting docs | docs + `asa.ts` | `ASCEND_ASA_ID` env + assert (M1-4) |
| — | Sub-parcel upgrades likely broken under algosdk v3 | `upgrades.ts:28` | ARC-69 config notes (M2-4) |
| — | Wallet popup vectors P1 (remount re-arms auto-auth), P3 (purge aborts resume) | `App.tsx:40`, `WalletContext.tsx:252,355-361,405` | Single provider + guard (M1-3) |
| — | No WebGL context-loss handler | client `Canvas` | Reproduce first (G2) |
| — | `/admin` unlinked; `index.html` blank root | — | U5/U6 |

### Mainnet gates
- No funds/ASA/transfer code toward mainnet without `/mainnet-gate` PASS + `algo-auditor` PASS
- `wip/atomic-purchase` never merges
- `ops/kestra/` never points at mainnet
- `VITE_TEST_GLOBE` must read `false` before deploy
- Migrations `0000`–`0016` applied pre-deploy
- `SESSION_SECRET` stable

---

## 15. Test Results

| Suite | Count | Last Result | Gate |
|---|---|---|---|
| Server unit tests (battle engine, tuning, rng, economy) | 244 | 244/244 green | `test:server` |
| Client unit tests (terraform, parcels) | ~213 | — | `test` |
| Deterministic game-math core coverage | — | ~93% (curated) | `coverage:server` ≥80% |
| Whole-package coverage (informational) | — | ~22% | `coverage:server:full` (not a gate) |
| Aggregate typecheck | — | `tsc --build` | `typecheck` |
| Browser smoke tests | Missing | Planned: Playwright (landing → dev login → globe mounts) | Phase 17 |

415 server + 213 client tests total. Coverage gate is on the curated deterministic core only (~93%), not whole-package (~22%).

---

## 16. Technical Debt Register

| Item | Location | Impact |
|---|---|---|
| Exposed GitHub token in git history (PR #278) | git history | SEV1 — rotate required |
| `HALT_DB=true` in prod `fly.toml` | `fly.toml:46` | Production 503 until unset |
| Dev flags (`VITE_DEV_MODE`, `DEV_LOGIN_ENABLED`, `FREE_PURCHASES`) in prod | `fly.toml:17,33,38` | TestNet-only playtest; M3-4 exit |
| Damage never settles to plots (weapon system cosmetic/stat-only) | `server/weapons/engagementStore.ts:156` | Phase 8 W1 |
| Missile engagements disconnected from plot-conquest engine | `server/weapons/` + `storage/` | Phase 8 W3 |
| Loadout persisted but never consulted by `fireWeapon` | `server/weapons/service.ts:103` | Phase 10 W2 |
| Sub-parcels DB-only; no on-chain mint | `routes.ts:3565` | Phase 26 N4 |
| Sub-parcel upgrades detached note txns (algosdk v3 Address bug) | `upgrades.ts:28`, `routes.ts:3642` | Phase 26 N4 |
| Weapon NFT mint 503 without `PUBLIC_BASE_URL` | `routes.ts:2644` | Phase 26 W5 |
| No atomic delivery/rollback on paid purchase | `routes.ts:2084-2098` | Phase 6a |
| ASCEND ASA ID not pinned (conflicting docs) | docs + `asa.ts` | Phase 6b |
| Metadata/images mutable, centrally hosted, no IPFS | `routes.ts:929` | Phase 26 N5 |
| Mainnet plot ASAs keep admin `manager`/`reserve` | `land.ts:57-60` | Phase 26 N6 |
| Wallet popup vectors P1/P3 | `App.tsx:40`, `WalletContext.tsx` | Phase 6/M1-3 |
| `placeBet` non-atomic double-credit | `db.ts:3216` | M1-2 |
| `grantWelcomeBonus` double-enqueue | `routes.ts:444` | M1-1 |
| No DB indexes (migration 0013 pending) | migrations | M1-6 |
| Rate-limiter not extended to trade/markets/weapons/sub-parcels/factions | `rateLimitStore.ts` | M1-6 |
| No WebGL context-loss / `visibilitychange` handler | client `Canvas` | G2 |
| No RTS touch vocabulary on globe | `GlobeParcels.tsx` | G1 |
| `/admin` unlinked from nav | — | U5 |
| `index.html` blank `#root` until React mounts | `index.html` | U6 |
| Dead `BottomNav.tsx` | — | U2 |
| `WarRoomPanel` `Date.now()` clock drift | `WarRoomPanel.tsx:29,154` | U4 |
| No machine-readable state registry JSON | — | Phase 13 |
| No agent kill-switch flags | `server/agentFlags.ts` missing | Phase 14 |
| No central flag module | `shared/flags.ts` missing | Phase 16 |
| ~140 dead remote branches | git | Phase 18 |
| Parked `api-server`/`lib/*` island | — | Phase 18 decision |

---

## 17. Missing Features (from roadmap)

- P2P plot marketplace (Phase 11)
- Season arc definitions (Phase 11)
- Mission Control `/mission-control` route + `GET /api/ops/*` aggregation (Phase 3)
- Agent kill switches for workers #2/#5/#6/#7 (Phase 14)
- Central flag module `shared/flags.ts` (Phase 16)
- Playwright browser smoke pack (Phase 17)
- Onboarding quest chain (Phase 5)
- Aether AI companion panel (Phase 4)
- Ship/Aether Voyager system (Phase 9)
- HERMES router contracts (Phase 12)
- Weapon deploy UI + loadout persistence affecting fire (Phase 10)
- Weapon damage settlement → plot state (Phase 8)
- Sub-parcel on-chain recording via ARC-69 (Phase 26/M2-4)
- NFT metadata immutability (ARC-19 + IPFS pinning) (Phase 26/M3-3)
- Mainnet ASA role ADR (drop `manager`/`reserve`?) (Phase 26/M3-3)
- Monetization / business model with priced launch funnel (Phase 22)
- MVP definition (Phase 23)

---

## 18. Immediate Blockers

1. **Fly.io org suspended** — overdue invoice; `frontiernext.fly.dev` did not respond. Production deploy of `e16ab28` failed 2026-12-19. Owner must pay invoice at `https://fly.io/dashboard/kudbee/billing`.
2. **`HALT_DB=true` in `fly.toml`** — database kill switch on; API returns 503 even after restore until `HALT_DB` is unset (PR #280 auto-deployed 2026-07-22).
3. **Exposed GitHub token** from PR #278 in git history — compromised; must be rotated.
4. **Uncommitted in-flight work** on `feat/living-territory` — territory rules/storage/service not yet merged to `main`.
5. **No mainnet path** — TestNet only; `/mainnet-gate` + `algo-auditor` required before any funds/mainnet code.

---

## 19. Recommended Roadmap (summary)

**Month 1 — Funds safety + wallet truth** (money paths must not lie):
- M1-1: `grantWelcomeBonus` atomic double-enqueue fix (`fix/welcome-bonus-double-enqueue`)
- M1-2: `placeBet` atomic double-credit fix (`fix/placebet-atomicity`)
- M1-3: Wallet popups P1+P3 — single provider + auth guard; ADR for P2 cross-origin (`fix/wallet-single-provider`)
- M1-4: Pin ASCEND ASA id — `ASCEND_ASA_ID` env + startup assert (`fix/pin-ascend-asa`)
- M1-5: Mint-retry worker + failed-mint recovery policy (`feat/mint-retry-delivery`)
- M1-6: DB indexes (migration 0013) + rate-limiter extension + middleware-binding coverage test (`chore/db-indexes-ratelimit`)

**Month 2 — Combat convergence + on-chain completeness:**
- M2-1: Weapon damage settlement (`feat/weapon-damage-settlement`)
- M2-2: Settled damage feeds plot state; badges on impact only (`feat/combat-convergence`)
- M2-3: Loadout wiring + armory UX fixes + U1/U4/U5/U6 (`feat/armory-loadout-polish`)
- M2-4: Sub-parcel/upgrade on-chain via ARC-69; fix algosdk-v3 Address bug (`feat/subparcel-onchain-arc69`)
- M2-5: Weapon-NFT mint completion + custody/claim parity (`feat/weapon-nft-claim`)
- M2-6: UI consistency pass (`fix/ui-consistency-pass`)

**Month 3 — AAA security posture + launch path:**
- M3-1: `/security-pass` over ASCEND/claim/purchase surface (`docs/security-pass-ascend-claims`)
- M3-2: `/test-matrix` refresh + Playwright smoke pack (`test/browser-smoke-pack`)
- M3-3: NFT metadata immutability (ARC-19 + IPFS); mainnet ASA role ADR (`feat/nft-metadata-immutability`)
- M3-4: Flag governance + CI dev-flags/mainnet guard (`chore/central-flag-module`)
- M3-5: UI master design pass (`docs/ui-master-design`)
- M3-6: `/mainnet-gate` dry run; MVP definition signed (`docs/mainnet-gate-dryrun`)

**Backlog (slot where capacity allows):** FIRST_10 PRs #1–#6, Mission Control v1 + kill switches, `smoke:testnet` live run, onboarding quest chain, HERMES contracts, econ telemetry → marketplace, G1 globe touch vocabulary, G2 WebGL context-loss fix.

---

## 20. Investigation Method & Constraints

- **Scope:** Read-only investigation of `C:\Users\domin\Downloads\testLM\FRONTIERNeXt` at commit `ea1c20b`, branch `feat/living-territory`.
- **Constraints honored:** No new worktree/branch/clone; no code modifications; no commits/pushes/deploys; no mnemonics/private keys exposed; no money spent; no MainNet transactions executed.
- **Files read:** root config (`package.json`, `pnpm-workspace.yaml`, `tsconfig*.json`, `fly.toml`, `Dockerfile`, `.replit`); docs (`README.md`, `CLAUDE.md`, `LOCAL_DEV.md`, `docs/HANDOFF.md`, `docs/FRONTIER_MASTER_ROADMAP.md`, `docs/FRONTIER_MASTER_ARCHITECTURE_TRUTH.md`); game docs (`ARCHITECTURE.md`, `ECONOMICS.md`, `TOKENOMICS.md`, `GAME_MANUAL.md`, `BUG_FIX_REPORT.md`, `CHANGES.md`); client (`App.tsx`, `main.tsx`, `pages/game.tsx`, `pages/landing.tsx`, `components/game/PlanetGlobe.tsx`, `GlobeParcels.tsx`, `GlobeTerrain.tsx`, `CommTerminal.tsx`, `lib/algorand.ts`, `lib/walletManager.ts`); server (`index.ts`, `routes.ts`, `storage.ts`, `storage/db.ts`, `storage/mem.ts`, `storage/game-rules.ts`, `storage/ai-engine.ts`, `wsServer.ts`, `security.ts`, `auth.ts`, `services/chain/client.ts`, `asa.ts`, `land.ts`, `weapon.ts`, `delivery.ts`, `engine/battle/resolve.ts`); shared (`schema.ts`, `economy-config.ts`, `battle-sequence.ts`, `combatProfile.ts`, `weapons/`); migrations 0000–0017 (0017 untracked).

---

## 21. Sign-off

- Report author: Kilo (code agent), read-only audit
- Repository: FRONTIERNeXt @ `ea1c20b`, branch `feat/living-territory`
- No code was modified, committed, branched, or deployed.
- No mnemonics, private keys, or secrets were exposed.
- No funds were spent and no MainNet transactions were executed.
