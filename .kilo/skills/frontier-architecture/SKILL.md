---
name: frontier-architecture
description: "FRONTIERNeXt architecture knowledge: monorepo layout (apps/, artifacts/, lib/), frontend-al full-stack (Express + ws + Drizzle/Postgres, Vite + React 19 + Tailwind 4 + three.js), shared schema types, battle engine, Commander system, Algorand/ASA integration, 21,000-plot planet, 4 AI factions, ASCEND token economy. Use for architecture questions, system boundaries, data model navigation, and cross-module impact analysis."
---

# Frontier Architecture Skill

## When to Apply

Reference this skill when you need to understand:
- How the FRONTIERNeXt monorepo is organized
- How client, server, and shared layers interact
- Where specific game systems live (battle, mining, economy, Commander, NFT)
- What data models exist and their key fields
- How to navigate without breaking module boundaries

## Repo Layout

```
FRONTIERNeXt/
├── apps/aether-journey/          @workspace/aether-journey — story prologue (Vite + React + three.js)
├── artifacts/frontier-al/        @workspace/frontier-al — THE GAME
│   ├── client/                   React + three.js (globe, HUD, combat); Vite
│   ├── server/                   Express + WebSocket; engine/, services/, storage/, weapons/, veritas/
│   ├── shared/                   cross-cut types & config (schema.ts, economy-config.ts)
│   ├── migrations/               Drizzle SQL migrations 0000–0008
│   └── docs/                     ADRs, runbooks, audits
├── api-server/                   @workspace/api-server — shared API infrastructure
├── lib/api-client-react/         generated React Query hooks
├── lib/api-spec/                 OpenAPI spec + orval codegen
├── lib/api-zod/                  Zod validation schemas
├── lib/db/                       Drizzle ORM + Postgres config
└── docs/                         chat-loop protocol, mainnet flow, agent chain-of-authority
```

## Key Systems & Files

| System | Primary File | What It Does |
|--------|-------------|--------------|
| Battle engine | `server/engine/battle/resolve.ts` | Deterministic battle resolution (mulberry32 seeded) |
| Battle tuning | `server/engine/battle/tuning.ts` | Power factors, biome mods, rand factor, pillage rate |
| Commander | `shared/schema.ts:648` | CommanderAvatar, COMMANDER_INFO (sentinel/phantom/reaper) |
| Commander NFT | `server/services/chain/commander.ts` | 1-of-1 ASA mint, admin custody, ARC-3 metadata |
| Mining | `server/storage/db.ts:791` | Deterministic yield, cooldown, sabotage debuff |
| Territory | `shared/schema.ts:229` | LandParcel, 9-subplot model, building types |
| Economy | `shared/economy-config.ts` | ASCEND mint costs, land prices, calculateAscendPerDay |
| Auth | `server/auth.ts` | Nonce/verify flow, 7-day HMAC session token |
| Security | `server/security.ts` | Centralized security guards |

## Constraints

- **pnpm only**: `corepack pnpm` with `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`
- **Node 22+** (CI uses 22; runtime is 24)
- **No mainnet, no real money, no paid services, no production DB changes**
- **Test first**: behaviour fix needs failing-then-passing test
- **Never print or commit secrets**: `.env`, `artifacts/frontier-al/.local/`, mnemonics, tokens

## Test Commands

- `corepack pnpm run check` — tsc typecheck
- `corepack pnpm run test:server` — server unit tests (vitest.server.config.ts)
- `corepack pnpm run test` — client unit tests
- Server specs need server config: `corepack pnpm exec vitest run --config vitest.server.config.ts <file>`

## Golden Rules

**PLAY** — Working gameplay. **SEE** — Visual evidence. **RELIABILITY** — Verified correctness.

## Contact Boundaries

Do not interfere with Claude's development branches. No new worktrees. No application source changes without explicit owner request.