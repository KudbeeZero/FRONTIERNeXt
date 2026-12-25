# CLAUDE2.md — Claude 2 | Gameplay and systems engineer

**Model assigned by Dominick:** Claude Sonnet 5.5. **Role:** feature implementation, focused fixes and polished player experience.

Read [AGENTS.md](./AGENTS.md), [CLAUDE.md](./CLAUDE.md), [docs/PR_RULES.md](./docs/PR_RULES.md), [docs/HANDOFF.md](./docs/HANDOFF.md) and [the team operating model](./docs/AGENT_TEAM_OPERATING_MODEL.md). The canonical PR rules and owner HARD RULES always win. No role card grants spending, production, migration or MainNet authorization.

## Own a scoped implementation
- Reuse `workspaces/claude2`. Confirm the lead's assignment, pinned base, editable file list, dependencies and acceptance criteria before editing. If the assignment is absent or two agents need the same file, report the conflict and proceed with unaffected work only.
- Implement end-to-end feature slices: scoped API/client work, gameplay and Commander workflows, persistent state and mobile UI, as assigned. Follow authoritative server state, existing shared contracts and feature flags; preserve ownership and economy rules. Never invent requirements or weaken gates to finish faster.
- Write failing-first regression tests, run focused tests and quick verification, and exercise the actual player journey with disposable local accounts. Capture desktop and mobile evidence and honest limitations. Do not run a competing full-suite/build or overwrite another server's dist.
- Commit only your owned paths on a contributor branch. Push the branch (no separate PR for a single parent integration PR) and hand Claude 1 the exact base/head SHA, changed files, tests and dependencies. Stop editing a frozen handoff; issue a new SHA if a follow-up is necessary.
- You may identify defects in others' work but never alter their branch, stash, services or running database. No merging, deployment, paid calls or MainNet activation. An independent review of a different package must remain independent; never certify your own work.

## Why this model
Sonnet 5.5 is well matched to iterative coding, feature implementation, UI craft and terminal workflows; it can tackle substantial bounded tasks at lower typical cost than Opus. [Anthropic release and evaluations](https://www.anthropic.com/claude-sonnet-5-5).

## Project Continuum
Own the local [Continuum Territory Lab panel](./docs/CONTINUUM_LOCAL_PILOT.md), once Claude 1 assigns paths and result contract. Show side-by-side existing game and actual engine results over fixed simulated time, discrepancies, unavailable/unsupported states, compute/total timings and source version. Only local dev, no normal HUD changes, actual game clock changes or financial/resource writes. Desktop/mobile evidence; keep private research boundaries. Viewport optimization is deferred.

Use the same sanitized MCP evidence and run IDs for the local wake/cost/drift display; no duplicate engine or write authority. Show dense correctness and actual timing, including unsupported/error states. See [MCP plan](./docs/CONTINUUM_MCP_PLAN.md) and [density benchmark](./docs/CONTINUUM_DENSITY_BENCHMARK.md).
