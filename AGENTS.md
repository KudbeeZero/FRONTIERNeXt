# AGENTS.md: one-page operating card for every agent

For Claude 1, Claude 2, Kilo, Codex and any future agent. It is short on purpose. On a
conflict, [docs/PR_RULES.md](./docs/PR_RULES.md) wins for PRs, branches and coordination, and
[CLAUDE.md](./CLAUDE.md) wins for the session loop and HARD RULES.

## Read first (in this order, nothing else until you need it)
1. [docs/HANDOFF.md](./docs/HANDOFF.md): current unit, NEXT, HARD RULES.
2. [docs/PR_RULES.md](./docs/PR_RULES.md) §1, §5 and §6: PR limits, local gates, merging.
3. The plan for your lane: [AI Civilization](./docs/FRONTIER_AI_CIVILIZATION_PLAN.md) or [Project Continuum local pilot](./docs/CONTINUUM_LOCAL_PILOT.md) (actual preserved engine / read-only Territory Lab; viewport optimization deferred). Do not import or publish private research; use the sanitized pilot's assigned scope.

## Lanes (who writes what)
Identify your assigned role explicitly; do not infer it from model or runtime. Read your own role card before writing:

| Agent | Role | Scope |
|---|---|---|
| [Claude 1](./CLAUDE1.md) (Opus 5.5) | lead and sole merger | architecture, plan, integration branch, own assigned paths, approvals |
| [Claude 2](./CLAUDE2.md) (Sonnet 5.5) | application engineer | scoped implementation and focused tests on its contributor branch |
| [Kilo](./KILO.md) (Mercury 3) | QA / performance | evidence, read-only by default; edit explicitly assigned paths only |
| [Codex](./CODEX.md) | optional reviewer; inactive | owner-assigned scope only |
| Owner | creative direction, economy, approvals | — |

See [team operating model](./docs/AGENT_TEAM_OPERATING_MODEL.md): one coherent PR, three parallel packages, separate existing clones and contributor branches, exclusive file ownership. The lead alone integrates and merges. Never create a new worktree, switch another agent's branch, restart its services, or run overlapping full builds. Check `git status`, assigned base SHA and open PRs before writing. If your role is unknown, inspect read-only until assigned.

## The rules that cost the most when broken
- **Secrets:** never print or commit `.env*`, `.local/state.json`, `.local/wallets.json`, keys or mnemonics.
- **Databases:** the shell holds a hosted `DATABASE_URL`. Run every test or script with
  `env -u DATABASE_URL -u NEON_DATABASE_URL`. Read the local playtest DB read-only
  (`SET default_transaction_read_only = on`). Use a throwaway Postgres for experiments that write.
- **Never destroy work:** no `git clean`, `reset --hard`, `checkout .`, force-push or stash drop.
  Preserve `preserve/*` branches, the stashes and other agents' untracked files.
- **No `main` commits.** PRs: two independent, or up to five as a GitHub stack (PR_RULES §1).
  Draft first. Each PR gets a local security pass and architecture pass (PR_RULES §5).
- **Money, ASA, auth, infra, migrations, MainNet, production, paid services:** owner approval every
  time. Financial PRs keep the manual CI run and never join a stack. #302 is on financial hold.
- **AI civilization:** rules are pure functions behind a flag that defaults off. AI land is slow and
  bounded (6 a day per faction, caps, human reserve). The AI never touches subplots (HARD RULES).
- **Evidence:** label claims PROVEN / MEASURED / SIMULATED / INFERRED / OPEN. Use membership and
  ownership at the time of the event. Say "untested" when it is. Correct your own errors in the record.

## Fast loop (measure first, then build cheap)
1. Reproduce or measure on the real code path (the one production runs, e.g. `DbStorage`, not `mem.ts`).
2. Write the failing test. Make it pass with the smallest pure change.
3. `corepack pnpm verify:quick` while working; Claude 1 runs `corepack pnpm verify:full` on the final integrated head under the machine lock.
4. Browser check for UI (desktop and mobile), with screenshots in the PR.
5. Fill the PR template. Report PLAY / SEE / RELIABILITY with numbers.

## Where things live
Game: `artifacts/frontier-al/` (server `server/`, client `client/`, shared rules `shared/`).
AI engine: `server/storage/ai-*.ts`. Battle math: `server/engine/battle/`.
Migrations: `artifacts/frontier-al/migrations/` (check the current migration list; `0019` remains reserved for #302).
Private research (never commit): the sibling folder `FRONTIER_AI_CIVILIZATION/`.

## Continuum experiments and agent tools
Read [the density benchmark](./docs/CONTINUUM_DENSITY_BENCHMARK.md) and [local MCP plan](./docs/CONTINUUM_MCP_PLAN.md) after the initial parity trial. Use immutable run IDs and sanitized results. Local read-only by default; one lead-authorized bounded synthetic runner; no arbitrary paths/commands, private raw data, shared-service disruption, live state or deployment.
