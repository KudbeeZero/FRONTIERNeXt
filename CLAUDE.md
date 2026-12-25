# CLAUDE.md — standing instructions

This repo is worked on across many short-lived chat sessions. Follow the
**Session Relay Protocol** ([docs/SESSION_PROTOCOL.md](./docs/SESSION_PROTOCOL.md)):
**one chat = one reviewed PR**, and the handoff between chats is an audited
artifact, not trust.

> This file has two halves. The **chat loop** (below) governs *how* every session
> runs — read the baton, audit, do one unit, close out. The **codebase reference**
> (further down) is the map of *what* you're working in. Read the loop rules first;
> they override default behavior.

## Agent identity and parallel contribution

Both Claude sessions read this file, but their responsibilities differ. Claude 1 (Opus 5.5) is the lead and sole merger; read [CLAUDE1.md](./CLAUDE1.md). Claude 2 (Sonnet 5.5) is the scoped implementation engineer; read [CLAUDE2.md](./CLAUDE2.md). Kilo uses [KILO.md](./KILO.md); Codex is inactive unless assigned. The [team operating model](./docs/AGENT_TEAM_OPERATING_MODEL.md) governs parallel contributions to a single integration PR. The lead alone runs the merge/closeout part of /ship. Contributors hand off committed SHAs and evidence instead of opening duplicate PRs or merging. If the current role is not explicitly assigned, remain read-only until clarified. Do not change other sessions' checkouts or services.

## Every chat

> The Session Relay Protocol is now a **single-agent end-to-end run** via `/ship`
> — no inter-chat wait, no separate manual audit of a previous chat's PR. The
> full procedure is in [`.claude/skills/ship/SKILL.md`](./.claude/skills/ship/SKILL.md)
> and the protocol is documented in [docs/SESSION_PROTOCOL.md](./docs/SESSION_PROTOCOL.md).
>
> **`/frontier` is the development director.** Use `/frontier <goal>` (or no argument to resume
> the handoff) for Frontier work. It reads this file and [docs/HANDOFF.md](./docs/HANDOFF.md),
> selects one scoped unit, and runs the PR and CI steps through `/ship`. `/ship` stays the single
> end-to-end procedure for one unit. `/frontier` adds goal selection, the PLAY/SEE/RELIABILITY
> report and the standing authorization below. Neither skill grants authority beyond this file and
> [docs/PR_RULES.md](./docs/PR_RULES.md).

1. **Read the concise baton.** Read [docs/HANDOFF.md](./docs/HANDOFF.md) (≤80
   lines: Current unit · NEXT · Last result · Definition of done · HARD RULES).
   It is the single source of truth for what's next. Full history is in
   [docs/HANDOFF_LOG.md](./docs/HANDOFF_LOG.md).
2. **Run the applicable role's loop.** Only Claude 1 owns the integration PR and executes the merge/closeout portion of `/ship`. For a contributor, complete the assigned package, keep its own branch, and deliver its exact commit and evidence to Claude 1. **For the lead, run `/ship`.** It reads the baton, branches off clean `origin/main`,
   implements exactly one unit (failing-first test for any behavior change),
   self-verifies (`pnpm verify:quick` while working, `pnpm verify:full` on the final head),
   **self-audits its own diff** before opening the PR, opens **exactly one** PR into `main` with
   an Audit checklist, confirms the gate for that PR (see Invariants), squash-merges,
   syncs `main`, and rewrites the concise baton (Current → NEXT). No interim
   manual audit step, no waiting on a second chat.
3. **Lead end-of-run state is non-negotiable (contributors finish with a clean, pushed handoff and do not touch main):** `main` verified on its real head commit,
   the loop closed (or, when the gate cannot be completed, the PR left open with "unverified" in
   its description), and **everything pushed**: **what the owner sees on github.com
   must be exactly what you have locally.** The container is ephemeral; unpushed
   work is lost work. Verify with `git status` + `git log origin/<branch>..HEAD`
   (must be empty) before ending any session.

## Invariants

- **Pull requests follow [docs/PR_RULES.md](./docs/PR_RULES.md)** (canonical): at most two independent open PRs,
  or up to five as a GitHub stack (owner, 2026-12-25), one concern per PR, draft-first, local security
  and architecture checks, owner approval for merges and for any PR beyond those limits. The older
  sentence "one open PR at a time" is superseded.
- **Local-first verification (owner, 2026-12-23).** GitHub CI is manual-only. Work continuously; do not
  wait on CI. Routine nonfinancial PRs merge on a `pnpm verify:full` **PASS** stamp for the exact head
  commit with a clean tree, complete reviews and browser verification for UI changes; run it once, on the
  final head, and a later commit that only touches `docs/` does not void it (docs/PR_RULES.md §6). Financial,
  blockchain, ASA, auth, infrastructure and migration PRs also need a green **manual** CI run
  (`gh workflow run ci.yml --ref <branch>`) plus their gates. SKIPPED or stale is never PASS; never merge
  a failed or unverified change. `verify:full` and `verify:release` take a machine-wide lock
  (`~/.frontier/verify.lock`, #351/#353) and wait while another clone's run holds it: overlapping runs made
  passing tests time out. Never delete another run's lock or write it by hand. One monitor per run or operation; never a duplicate. Security scanning
  (CodeQL) and independent security reviews stay in place.
- **Nothing lands on `main` unreviewed.**
- **Never over-claim** — a result is not "validated" unless a test backs it. Say
  "untested" when it is.

## Standing authorization and permanent requirements

**Standing authorization (owner, 2026-12-21).** Within a session the director may continue across
completed units without asking again, for:
- opening, updating and marking draft PRs ready, within [docs/PR_RULES.md](./docs/PR_RULES.md);
- squash-merging a **routine nonfinancial** PR once `pnpm verify:full` passes on its exact head, applicable
  reviews have no unresolved findings, and the scope was approved by the owner.

**Still requires explicit owner approval, each time:** financial, blockchain-settlement, ASA or
transfer, authentication, production infrastructure, destructive migrations, MainNet, production
deployment, paid spending, or a third open PR. For a financial merge, standing authorization never
waives the per-merge approval, the independent review recorded in `docs/audits/`, or the manual CI run.
`/mainnet-gate` and `algo-auditor` gate MainNet enablement, not merges to `main` (docs/PR_RULES.md §6).

**Limits that always apply:** at most two independent open PRs, or up to five stacked (docs/PR_RULES.md §1); one writer per checkout; never discard or
overwrite another contributor's uncommitted work or stashes (preserve them, verify the hash, then
coordinate); one scoped unit per session.

**PLAY, SEE and RELIABILITY are permanent requirements.** Every development session delivers at
least one of them, ideally all three. Every completion report states:
- PLAY: what the owner can play now, and the shortest route to try it;
- SEE: visual evidence with file paths (screenshots or a recording);
- RELIABILITY: what measurably changed, with test counts.

Mark any category without a deliverable as **pending**. Documentation, planning, PR management and
passing existing tests alone do not satisfy these requirements.

## Reply format (keep it short)

End substantive replies with:

```
Summary: <what changed — and does it actually work, test-backed or not?>
Next:    <merged PR link + pushed + verify:full PASS on the final head?, or what's the next unit / branch?>
PLAY:    <what the owner can play now, and the shortest route — or pending>
SEE:     <visual evidence with file paths — or pending>
RELIABILITY: <what measurably changed, with test counts — or pending>
```

## App-specific rules

This file governs the **chat loop**. For app-side working conventions (token
efficiency, subagent policy, headless visual testing, session close-out), defer to
[`artifacts/frontier-al/CLAUDE.md`](./artifacts/frontier-al/CLAUDE.md). If the two
ever conflict, the app file wins on app matters; this file wins on the chat loop.
The funds/pricing/finality/atomic-delivery **HARD RULES live in this file** (below)
and are enforced by the `/mainnet-gate` + `algo-auditor` gates — not in the app file.

## Roadmap & queue

The living roadmap is [`docs/FRONTIER_MASTER_ROADMAP.md`](./docs/FRONTIER_MASTER_ROADMAP.md)
(26 phases; **Phase 25 = the current 3-month unit queue**, mirrored in the baton;
**Phase 26 = NFT & on-chain state completeness**). `artifacts/frontier-al/ROADMAP.md` and
`artifacts/frontier-al/docs/ROADMAP_90DAY.md` are superseded — don't work from them.

## Mainnet readiness flow

On the road to Algorand mainnet, a workflow layer of process gates sits on top of
the chat loop — see [`docs/MAINNET_READINESS_FLOW.md`](./docs/MAINNET_READINESS_FLOW.md).
The skills: `/pr-gate` (mechanical pre-merge go/no-go), `/security-pass` (surgical
security review — fix + test + document), `/mainnet-gate` (read-only PASS/CONCERNS/
FAIL mainnet check, the concrete impl of the gate referenced above), `/test-matrix`
(visible coverage grid), `/ci-check` (enumerate every check's exact per-check state
when a status indicator is ambiguous or "still red" — never trust a single visual
icon), and `/end-session` (safe stop + dated session note). They are process only —
they do not change game behavior. Nothing reaches mainnet without a PASS from
`/mainnet-gate` **and** an `algo-auditor` pass.

---

# Codebase reference

## What this repo is

**FRONTIERNeXt** is a pnpm monorepo. Its flagship is **FRONTIER-AL** — a persistent,
blockchain-backed strategy game: a 3D rotating planet of **21,000 plots** across 8
biomes, four autonomous AI factions, and real **Algorand TestNet** stakes (each plot
mints an ARC-3 NFT; the **ASCEND** token is ASA `755818217`). The rest of the repo is
shared libraries, a second front-end (a story-mode prologue), and infrastructure.

Start at the top-level [README.md](./README.md) for the player-facing doc index, and
[`artifacts/frontier-al/README.md`](./artifacts/frontier-al/README.md) for the deep
technical reference.

## Workspace layout

This is a **pnpm workspace** (`pnpm-workspace.yaml`). Packages live under
`apps/*`, `artifacts/*`, `lib/*`, `lib/integrations/*`, and `scripts`.

```
FRONTIERNeXt/
├── apps/
│   └── aether-journey/        @workspace/aether-journey — story-mode prologue
│                                (Vite + React + three.js; ElevenLabs voice/music pipeline)
├── artifacts/
│   ├── frontier-al/           @workspace/frontier-al — ◍ THE GAME (full-stack)
│   │   ├── client/            React + three.js (globe, HUD, combat); Vite
│   │   ├── server/            Express + WebSocket; engine/, services/, storage/, weapons/, veritas/
│   │   ├── shared/            cross-cut types & config (schema.ts, economy-config.ts, orbitalEngine.ts…)
│   │   ├── migrations/        SQL migrations 0000–0024 (0019 reserved for #302)
│   │   ├── docs/              ADRs, runbooks, audits, DATA_RECONCILIATION
│   │   └── *.md               player + builder docs (GAME_MANUAL, ECONOMICS, ARCHITECTURE, DEPLOYMENT…)
│   ├── api-server/            @workspace/api-server — shared API infrastructure
│   └── mockup-sandbox/        @workspace/mockup-sandbox — prototyping (EXCLUDED from aggregate typecheck)
├── lib/
│   ├── api-client-react/      @workspace/api-client-react — generated React Query hooks
│   ├── api-spec/              @workspace/api-spec — OpenAPI spec + orval codegen
│   ├── api-zod/               @workspace/api-zod — Zod validation schemas
│   └── db/                    @workspace/db — Drizzle ORM + Postgres config
├── scripts/                   @workspace/scripts — build & utility scripts
├── ops/kestra/                Kestra workflow definitions (health/uptime/routing) — never point at mainnet
├── docs/                      chat-loop protocol, mainnet flow, agent chain-of-authority, audits
└── night-reports/ · session-notes/   dated run logs
```

> **`artifacts/frontier-al/` is where almost all real work happens.** The globe
> (`client/src/components/game/globe/**`) is the current focus area — it is real,
> server-data-driven code, not a placeholder.

## Tooling & conventions

- **Package manager: pnpm only.** A `preinstall` hook deletes `package-lock.json` /
  `yarn.lock` and refuses non-pnpm agents. Pinned to pnpm **10.33.0** in CI. Node **22+**
  (CI uses 22; Replit runtime is 24).
- **Supply-chain guard:** `pnpm-workspace.yaml` sets `minimumReleaseAge: 1440` (1 day).
  **Do not disable it.** New deps must be ≥1 day old unless allowlisted in
  `minimumReleaseAgeExclude`. Shared dependency versions are pinned in the workspace
  `catalog:` — prefer `catalog:` references over re-pinning.
- **TypeScript everywhere**, project-references build (`tsc --build` at root via
  `typecheck:libs`). `react`/`react-dom` are pinned to `19.1.0` (Expo constraint).
- **Stack:** Vite + React 19 + Tailwind 4 on the client; Express + `ws` + Drizzle ORM
  (Postgres) on the server; `three.js` (code-split) for 3D; `zod` for validation;
  `tsx` for running TS directly; `vitest` for tests.
- **License:** root is `UNLICENSED` / `private: true`; `frontier-al` is proprietary
  (`SEE LICENSE IN LICENSE`). Never commit secrets — document them in the env checklist;
  real values live in host dashboards / a secrets manager.

## Build, typecheck & test

**Root (aggregate):**

| Command | What it does |
|---|---|
| `pnpm install` | install workspace (frozen lockfile in CI) |
| `pnpm run typecheck` | `tsc --build` libs + per-package typecheck (**`mockup-sandbox` excluded**) |
| `pnpm run build` | typecheck, then `pnpm -r run build` across packages |

**FRONTIER-AL** (`pnpm --filter @workspace/frontier-al run …`):

| Command | What it does |
|---|---|
| `check` | `tsc` typecheck |
| `test:server` | server unit tests (battle engine, tuning, rng, economy); current counts: `pnpm verify:status` |
| `coverage:server` | **CI coverage gate** — fails if the deterministic game-math core drops below **80%** lines (curated `include`; ~93% today). `coverage:server:full` prints the whole-package figure (~22%) informationally — *not* a global-80% claim |
| `test` | client unit tests (terraform, parcels) |
| `dev` / `dev:server` / `dev:client` | run server (`:5000`) / client (`:3000`) |
| `build` / `start` | production build (`script/build.ts`) / serve `dist/index.cjs` |
| `db:push` | Drizzle schema push |
| `sim` / `veritas` | battle simulator / provable-fairness grind |

**Aether's Journey** (`pnpm --filter @workspace/aether-journey run …`):
`dev`, `build`, `check`, plus `voice:*` / `music:*` (ElevenLabs generators; need
`ELEVENLABS_API_KEY`).

**Verification** is local-first (owner, 2026-12-23): `pnpm verify:quick|full|release|status`
(`scripts/verify.mjs`) writes a stamp per tested commit. **CI** (`.github/workflows/ci.yml`) is
manual (`gh workflow run ci.yml --ref <branch>`): pnpm install → frontier-al `check` →
`test:server` → `test:server:db` → `coverage:server` → `test`. `verify:full` runs the same steps
plus a build, a migration check and a dependency audit; the merge gate is its PASS stamp on the
exact head commit (manual CI as well for financial/auth/infra PRs). The `coverage:server` step is a quantitative gate on the
deterministic game-math core (≥80% lines); it does **not** assert whole-package
coverage. See `artifacts/frontier-al/docs/COVERAGE_GATE.md`.

## Where things live (FRONTIER-AL)

- **Security & guards** are centralized — extend these rather than scattering logic:
  `server/security.ts`, `server/auth.ts`, `server/rateLimitStore.ts`,
  `server/idempotencyGuard.ts`, `server/routeOwnership.ts`, `server/stateScope.ts`
  (each has a `*.spec.ts`).
- **Game engine:** `server/engine/{ai,battle,markets,narrative,season}`.
- **Blockchain / economy:** `server/services/chain` (Algorand), `server/services/priceOracle.ts`;
  shared economy math in `shared/economy-config.ts`, `shared/weapon-economy.ts`.
- **Client 3D:** `client/src/components/game/globe/**` (parcels, terrain, atmosphere,
  HUD, weapon/observer layers).
- **DB schema:** `server/db-schema.ts` + `shared/schema.ts`; migrations in `migrations/`.

## HARD RULES (app) — do not violate off-hand

These belong to the game and are enforced by gates; see
[`artifacts/frontier-al/CLAUDE.md`](./artifacts/frontier-al/CLAUDE.md) for the full set.

- **No funds / ASA / transfer code is configured for, enabled on, or pointed at MainNet** without a
  `/mainnet-gate` PASS **and** an `algo-auditor` pass. Merging to `main` needs the financial merge
  conditions in docs/PR_RULES.md §6 instead.
- **Don't merge `wip/atomic-purchase`** (off-limits branch). Nothing in `ops/kestra/`
  may point at mainnet.
- **Don't reintroduce mock/demo data** into plot/HUD surfaces — they are live,
  server-driven.
- Don't change globe/combat/canvas behavior outside a scoped, audited unit.
- Verify `VITE_TEST_GLOBE` reads `false` before any deploy; all migrations in
  `artifacts/frontier-al/migrations/` must be applied (currently through `0024`; `0019` is reserved for #302).
- **AI land acquisition is slow and bounded (owner, 2026-12-25):** each AI faction buys at most 6 plots a day, at least 2 h apart; all AI together hold at most 25% of buyable land, each faction at most a quarter of that; cost rises with holdings; the AI never buys into the last 50% of free land (human reserve). Existing land is never confiscated. Spec: `docs/FRONTIER_AI_CIVILIZATION_PLAN.md` Phase D.
- **No AI subplot integration (owner, 2026-12-25):** the AI never buys, builds on, strikes or owns subplots. Subplots stay human-only until a separate owner-approved design.
- **AI rules ship behind a flag that defaults off**; evidence uses membership/ownership at the time of the event, never today's value.

## Conventions for new work

- One unit per chat, on this chat's branch; commit with clear messages; never commit
  to `main` directly.
- Centralize cross-cutting logic in small modules; **no fix without a test** (a test
  that fails before and passes after) for security/behavior changes.
- Document changes in the same commit: env (`ENV_VARS.md` /
  `docs/DEPLOYMENT_ENV_CHECKLIST.md`), audit reports under `docs/audit/`, and a dated
  `session-notes/` file.
- Treat **`docs/HANDOFF.md` as the authoritative baton.**
- **"CI is green" and "the fix works in production" are two separate claims —
  check both, don't conflate them.** Pin the exact head commit SHA before checking
  either. For CI, use `/ci-check` to enumerate every check's real state rather than
  reading a single visual indicator (a red/green icon can mean pending, failed, a
  required-check-name mismatch, or — for a repo's default branch specifically —
  something unrelated to CI entirely, like a branch-compare icon).
