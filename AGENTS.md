# AGENTS.md: one-page operating card for every agent

For Claude (both sessions), Kilo, Codex and any future agent. It is short on purpose. On a
conflict, [docs/PR_RULES.md](./docs/PR_RULES.md) wins for PRs, branches and coordination, and
[CLAUDE.md](./CLAUDE.md) wins for the session loop and HARD RULES.

## Read first (in this order, nothing else until you need it)
1. [docs/HANDOFF.md](./docs/HANDOFF.md): current unit, NEXT, HARD RULES.
2. [docs/PR_RULES.md](./docs/PR_RULES.md) §1, §5 and §6: PR limits, local gates, merging.
3. The plan for your lane, e.g. [docs/FRONTIER_AI_CIVILIZATION_PLAN.md](./docs/FRONTIER_AI_CIVILIZATION_PLAN.md).

## Lanes (who writes what)
| Agent | Lane | Writes |
|---|---|---|
| Claude (lead) | research, architecture, review, plan and rules; decides within the written plan | docs; stacked PRs it owns; never another lane's branch |
| Claude 2 | application writer for the current unit | application code in its PR branch |
| Kilo | QA and research | evidence and reports; no branches or pushes unless asked |
| Codex | assigned units only | its own branch, after checking the open PRs |
| Owner | creative direction, economy, approvals | — |

Only **one agent edits the shared checkout at a time**. Work elsewhere in a separate *clone*
(never a new worktree). Check `git status`, the branch and `gh pr list` before you write.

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
3. `corepack pnpm verify:quick` while working; `corepack pnpm verify:full` on the final head.
4. Browser check for UI (desktop and mobile), with screenshots in the PR.
5. Fill the PR template. Report PLAY / SEE / RELIABILITY with numbers.

## Where things live
Game: `artifacts/frontier-al/` (server `server/`, client `client/`, shared rules `shared/`).
AI engine: `server/storage/ai-*.ts`. Battle math: `server/engine/battle/`.
Migrations: `artifacts/frontier-al/migrations/` (through `0023`).
Private research (never commit): the sibling folder `FRONTIER_AI_CIVILIZATION/`.
