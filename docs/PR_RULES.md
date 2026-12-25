# Engineering operating standard (canonical)

This file is the one source of truth for pull requests, branches, CI cost and agent
coordination. It applies to Claude, Kilo, Codex and every future development agent.
Other instruction files (`CLAUDE.md`, `AGENTS.md`, `artifacts/frontier-al/CLAUDE.md`)
point here and do not repeat these rules. If a rule elsewhere conflicts with this file,
this file wins for pull requests, branches, CI and coordination.

## 1. Pull request limits

- **Up to five open pull requests, only as a stack (owner, 2026-12-25).** Outside a stack the
  limit stays **two**; a third unstacked PR needs owner approval.
- **What counts as a stack (GitHub rules):** each PR's base branch is the branch of the PR below
  it (the bottom PR targets `main`), so every PR shows only its own increment. Merge strictly
  bottom-up. After the bottom PR squash-merges, retarget the next PR to `main` (GitHub does this
  when the merged branch is deleted) and rebase it on the new `main`; never force-push a branch
  someone else has reviewed without saying so in the PR. Each PR names its position
  (`stack 2/4`), its base and what it depends on.
- Independent PRs that do not depend on each other are not a stack and count against the
  two-PR limit. Financial PRs (#302 and any funds/ASA/auth change) never join a stack.
- **Maximise each useful PR.** Start with one concrete player-facing or reliability outcome and its acceptance criteria. Group all related code, regression tests, docs, UI checks and evidence for that outcome; the three agents can deliver separate work packages into the same integration branch. Do not open a PR per bug observation, agent, file or commit. Do not inflate a PR with unrelated concerns, harmless churn, or financially sensitive changes to fill a quota. The size limits and reviewer comprehension still win: split a genuine oversized unit into reviewable stacked increments under §1–2.
- **One logical concern per PR.** A coherent milestone may contain multiple parallel work packages owned by different agents. Integrate them into the lead-owned PR rather than opening a PR per contributor. A stack is how a large concern is split honestly; unrelated concerns and financial work must still follow their own rules.

## 2. Size

- **Target: 800 changed lines or fewer** (added plus deleted), so each PR carries a full unit.
- **Normal ceiling: 1,500 changed lines**, excluding generated files and lockfiles. Claude 1 may accept **1,501–1,800** for an inseparable, reviewable milestone when the PR explains the exception and records the exact count. No separate owner approval is needed solely for this range; all other gates still apply.
- **Above 1,800:** split into reviewable increments or seek explicit owner approval for a specific exception before merging. The existing pure mechanical move/rename exception may exceed the cap when justified in the PR; pure documentation remains exempt.
- **Pure documentation is exempt** from size limits.
- Measure with `git diff --numstat origin/main...HEAD`. Never trim tests, docs or
  behaviour to satisfy a number. Never game the count.

## 3. Commits

- **Meaningful commits; no arbitrary quota.** As a planning heuristic, most routine PRs will have roughly 3–10 coherent commits; fewer or more are fine if the unit benefits. Each completed change is reviewable, builds and has relevant tests; a deliberately failing-first test checkpoint may be recorded as evidence and fixed in the next commit. Never combine unrelated edits just to meet a target. Preserve authorship and traceability of contributing commits. GitHub recommends [focused commits](https://docs.github.com/en/contributing/collaborating-on-github-docs/using-git-on-github-docs) and [reviewable changes](https://docs.github.com/en/pull-requests/concepts/helping-others-review-your-changes); it does not prescribe a per-branch commit count.
- **Squash merge.** `main` receives one commit per PR, subject `type(scope): summary (#n)`. A PR compares exactly one source/head branch to one target/base branch; separately reviewed work from multiple contributor branches is integrated by Claude 1 before final verification. Contributor branches do not need separate PRs if part of this unit.
- Do not rewrite history that has been pushed or reviewed. Rewriting an unpublished
  local branch is allowed.

## 4. Branches

- **New branches are authorized when a PR needs one**, and only for a properly scoped
  unit of work. Name it `type/short-topic`.
- **Never create speculative branches.** A branch exists only for work that is about
  to be committed, or that is preserved on purpose and recorded in the handoff.
- Keep local work that is not ready in a named local branch. Do not push it.
- **Squash-merge cleanup:** after GitHub confirms the merge, verify the resulting main commit and record contributor source SHAs, integrated SHA, review evidence and the PR link. The lead verifies each branch's intended diff is represented in the merged result (squashing changes ancestry; `git branch --merged` alone is insufficient). Retarget/reconcile stacked PRs first. Delete only the merged integration branch and incorporated contributor branches once they have no unique/unpreserved work, open dependents, active sessions or required audit references. If exact source commits must be retained for independent verification, keep a named evidence reference. Never force-delete an ambiguous branch; leave another agent's checkout and files untouched. Reuse each agent's clone rather than deleting an active workspace. Check status, stashes, unpushed commits, process use and backups before any authorized removal; preserve uncertain work and report it. No actual deletion is authorized merely by this document.
- **Worktrees:** do not create new worktrees. They share one `.git`, so one agent's stash, reset or
  hook run reaches another agent's work. Remove a worktree when its work is merged or the owner has
  said it may go.
- **Workspaces and folders (owner, 2026-12-25).** Nothing new is created loose beside the project.
  The project's parent folder (`testLM` on the owner's machine) holds only:
  - `FRONTIERNeXt`: the shared checkout that runs the playtest stack;
  - `workspaces/<agent>`: **one** clone per agent (`lead`, `claude2`, `kilo`). Reuse it by switching
    branches; do not make a clone per PR. A second clone for the same agent needs a reason recorded
    in the handoff and is deleted when that work is merged;
  - `FRONTIER_EVIDENCE/<topic>`: screenshots, logs and audit records;
  - `backups/`: database backups and safety copies (keep the newest three database backups);
  - the private research folders (never pushed, never cleaned by this rule).
  Temporary files go in the agent's own session scratch folder, not beside the project.
- **Cleanup (owner, 2026-12-25).** The agent that made a clone or backup removes it when its work is
  merged, or when it is older than 7 days, after checking that it holds nothing unique:
  `git status` clean, `git log --branches --not --remotes` empty and `git stash list` empty (or the
  stash is recorded and preserved). Anything that fails the check is reported to the lead, not
  deleted. Another agent's clone, backup or evidence is never deleted without that agent's or the
  owner's yes. Every removal is listed in the session report.

## 5. Lifecycle, gates and CI cost

- **Open as draft for financial PRs.** Routine PRs may open ready once their local gates pass and the PR body is complete.
- **Local-first verification (owner, 2026-12-23).** GitHub CI no longer runs automatically;
  local gates replace it for routine work (from the repository root, one at a time):
  ```
  corepack pnpm verify:quick     # during development: changed-file checks, secrets, tsc, related tests
  corepack pnpm verify:full      # before a routine merge: all suites, database suite, build, migrations, audit
  corepack pnpm verify:release   # before a release: full, plus the manual gates it lists
  corepack pnpm verify:status    # is the last stamp still valid for this tree?
  ```
  Each run writes `.verify/<mode>.json` with the tested commit and a working-tree
  fingerprint. Any later edit makes the stamp stale. Run focused tests throughout
  development; run `verify:quick` before every push. Restore
  `client/src/components/mission-control/` after `check` regenerates it.
- **SKIPPED is not PASS.** A run with a skipped step reports `INCOMPLETE`. A step that does
  not apply (no files of that kind changed) reports `N/A`. A required manual step (browser
  acceptance when client files changed) reports `PASS-PENDING-MANUAL` until it is done and
  recorded in the PR. Never describe an incomplete, pending or stale run as passing.
  The dependency audit is reported as `WARN` with advisory counts (main already carries
  known advisories); a PR that raises the critical or high count says so in its body.
- **Push at meaningful checkpoints, not every edit.** Batch related local commits and review fixes into one push per review round. Contributors push completed packages to their own branches; Claude 1 integrates them and pushes the combined candidate once it is ready. Preserve completed work and evidence; don't defer necessary backup/preservation merely to minimize push counts. Update the shared PR body with package status, exact head and evidence. No cosmetic pushes, empty commits or repeated CI dispatches.
- **GitHub CI is manual** (`gh workflow run ci.yml --ref <branch>`). The workflow file is
  kept unchanged apart from its triggers, and its header shows how to restore them. Run it
  for releases, for financial/auth/infrastructure PRs, and when `verify:full` cannot
  complete a step locally. CodeQL and other security scanning stay automatic.
- Do not add workflows unless one is necessary. Do not bypass financial or security gates.
- **Test first.** A behaviour change includes a test that fails before the fix and
  passes after. The PR names it.
- **Verify before claiming.** Report command output, not memory. Say "untested" when
  something is untested.

### Cost-conscious verification matrix (owner, 2026-12-25)

| Moment | Local verification | Hosted GitHub CI |
|---|---|---|
| During work | Focused failing-first tests; relevant typecheck/lint as needed | No routine dispatch |
| Contributor handoff / meaningful push | `verify:quick` and focused package evidence | No routine dispatch |
| Lead's final integrated routine PR | One `verify:full` on exact final head; browser acceptance for UI; security and architecture checklist | Manual CI not required for routine PRs when all local gates complete |
| Financial, ASA, auth, infrastructure, migration or release candidate | Final full/release verification and relevant independent review | One required manual run on the final head, as specified by §5–6; start alongside final local verification where practical |
| Required local step cannot run | Record blocker and use approved equivalent CI evidence; remain gated if requirements are not met | Dispatch only the necessary workflow; do not call a skipped test PASS |

The existing CI workflow is already manual-only (`workflow_dispatch`). Keep that behavior; no automatic full CI on every push, no duplicate full runs per contributor or review edit. If a meaningful change invalidates prior evidence, rerun the required final gate on the new exact head; do not claim stale results. The docs-only post-verification exception under §6 remains narrowly scoped. Do not disable CodeQL, secret scanning, dependency/security protections, branch protection or required independent reviews to save CI minutes. Never bypass a required gate or merge while final verification is incomplete. 

### Local security and architecture check (every PR, no CI needed)

Before a PR is marked ready, run and paste into the PR:
1. `corepack pnpm verify:quick` while working and `corepack pnpm verify:full` on the final head
   (the stamp is the evidence; GitHub CI is not required for routine PRs).
2. **Security pass** (`/security-pass` checklist, local): secrets, input trust, server-side
   authorisation on every changed route, database isolation, injection, rate limits.
3. **Architecture pass** (local): logic lives in the existing central module for its concern
   (no second copy, e.g. `mem.ts` vs `db.ts`), pure functions for rules, new behaviour behind a
   flag that defaults off, every database write that must be atomic is one statement or one
   transaction, the hot path's cost is measured (query count, rows, ms) not assumed.
Financial, blockchain, ASA, auth and infrastructure PRs still need the manual CI run and the
independent reviews in §6.

## 6. Merging

- **Routine nonfinancial PRs:** the lead merges when `verify:full` reports `PASS` for the exact
  head commit with a clean tree (`verify:status` shows VALID, commit equals the PR head), review
  comments are resolved or answered, and browser verification is done for UI changes. Paste the
  stamp summary (commit, result, step list with test counts) into the PR before merging. No
  separate reviewer is required. Owner standing authorization covers this (CLAUDE.md).
- **Financial, blockchain, ASA, auth, infrastructure and migration PRs** merge only when all of
  these hold on the exact head:
  1. `verify:full` `PASS` with a clean tree, and browser acceptance done where client files changed;
  2. a green manual GitHub CI run on that head;
  3. an independent review recorded in `docs/audits/` with verdict `PASS` for that head;
  4. the owner's approval of this merge, given in chat for this PR. Migrations also need the
     owner's approval of the migration itself.
  Financial PRs never join a stack.
- **Verify once, on the final head (owner, 2026-12-25).** `verify:full`, and the manual CI run where
  one is required (started at the same time, not after it), run once per PR: after the code is final
  and the reviews are in. Intermediate commits get focused tests (red first, then green) and
  `verify:quick` before each push; never a full run per commit.
- **Docs-only commits after the final run (owner, 2026-12-25).** A later commit that only adds or
  changes files under `docs/` (for example the independent review record in `docs/audits/`) does
  not require a new `verify:full` or CI run. The verified commit then counts as "the exact head" for
  the conditions above, provided the lead pastes `git diff --stat <verified-sha>..HEAD` into the PR,
  showing only `docs/` paths, before merging. Any other change (code, tests, migrations,
  `session-notes/`, Markdown outside `docs/`) needs a new run.
- **Agents other than the lead never merge.** Claude 2 and Kilo open PRs, request review and report
  SHAs; the lead merges. (Owner, 2026-12-25, after #358 was merged before its review.)
- Never merge a failed, incomplete, stale or unverified change.
- **MainNet is separate from merging.** Merging to `main` is not MainNet activation. Nothing is
  configured for, enabled on, or pointed at MainNet until `/mainnet-gate` and `algo-auditor` both
  pass. Those gates are read-only checks on enablement, not conditions for merging.

## 7. Agent coordination (shared checkout)

**Parallel contribution (owner, 2026-12-25):** Claude 1 is the lead and sole integration/merge owner. Claude 2 and Kilo may work concurrently on distinct packages in the same coherent PR using their existing clones and separate contributor branches off a pinned common base. The lead assigns exclusive file paths, interfaces and service ownership before work starts. Contributors deliver exact committed SHAs and evidence; the lead reviews and integrates their commits into the single PR, verifies the final combined head and merges only after §6. Contributors do not open duplicate PRs, push to the lead branch, or merge. No change to PR limits, financial gates or deployment authority. See [AGENT_TEAM_OPERATING_MODEL.md](./AGENT_TEAM_OPERATING_MODEL.md) and the root role cards.

- **Only one implementation agent modifies the shared checkout at a time.**
  Other agents perform read-only reviews.
- **Before implementation:** read the repository instructions, check branch and
  working-tree status, check the open PRs, check existing assignments and completed
  work, identify the current milestone, and avoid duplicating another agent's work.
- **Handoff must record:** branch and commit, changed files, verification results
  (commands and outcomes), remaining blockers, the next actionable task, and the
  running services with their owner.
- Do not stop processes owned by someone else.

## 8. Approval required from the owner

Request approval for:
- production deployment, MainNet activity, or any real-money transaction;
- new spending outside existing authorization;
- destructive database operations or irreversible data changes;
- changes to agreed economic policy;
- a third open PR outside a stack, or a sixth open PR;
- merging a financial PR (per-merge approval, §6), or any merge outside the routine rule in §6.

Proceed without approval for: code, local testing, browser verification, bug fixes,
documentation, performance work, UI work, necessary development branches, and focused
draft PRs within the limits of §1 (two independent, or up to five stacked).

## 8a. Project Continuum integration

Treat research as evidence, not production behavior. Read [CONTINUUM_LOCAL_PILOT.md](./CONTINUUM_LOCAL_PILOT.md) for the first local-only mathematical shadow milestone (actual preserved engine versus the current pure Frontier settlement reference). Keep private research in its existing private workspace; only reviewed, sanitized application changes and evidence may enter this repo. Use one coherent PR, the three-agent handoff, and an off-by-default local/dev-only feature gate with deterministic parity tests, measured performance and rollback. Keep the viewport optimization as [Pilot 02](./CONTINUUM_VIEWPORT_PILOT.md), separate from the full-engine shadow experiment. No mock, newly reimplemented proxy or synthetic baseline may be presented as the preserved engine or as a measured improvement over the actual game. Do not alter economic settlement, ownership, production services or schema without the relevant owner authorization. A simulation benchmark is not a live-game speedup.

## 9. Definition of done

A feature is complete when it is implemented, relevant automated tests pass, applicable
type checks and builds pass, browser behaviour is verified for UI changes, persistence is
verified where relevant, existing functionality still works, required independent reviews
are done, and limitations are written down. A passing build alone is not completion.

## 10. Reporting

Concise updates contain: what changed, what was verified, what remains, what the owner
can see or play, and any real decision the owner must make. Avoid repeated planning documents.

## Pull request template

Every PR uses `.github/pull_request_template.md`. Fill every section, or say in one line
why a section does not apply.
