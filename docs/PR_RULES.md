# Engineering operating standard (canonical)

This file is the one source of truth for pull requests, branches, CI cost and agent
coordination. It applies to Claude, Kilo, Codex and every future development agent.
Other instruction files (`CLAUDE.md`, `AGENTS.md`, `artifacts/frontier-al/CLAUDE.md`)
point here and do not repeat these rules. If a rule elsewhere conflicts with this file,
this file wins for pull requests, branches, CI and coordination.

## 1. Pull request limits

- **At most two open pull requests at a time.** Prefer one active implementation PR.
  A second PR is for independent work, a necessary fix, or a small dependency stack.
- **Do not open a third PR without owner approval.**
- **Do not open a PR for every minor task.** Group the implementation, its regression
  tests and its documentation in one focused PR.
- **One logical concern per PR.** Never mix unrelated changes into an existing PR.
- A milestone may span several focused PRs when that is the honest shape of the work.
- Do not manufacture PRs to look productive.

## 2. Size

- **Target: 400 changed lines or fewer** (added plus deleted).
- **Hard cap: 800 changed lines**, excluding generated files and lockfiles. Above
  the cap, split the work before review. A pure mechanical move or rename may exceed
  the cap when the PR says so.
- **Pure documentation is exempt** from size limits.
- Measure with `git diff --numstat origin/main...HEAD`. Never trim tests, docs or
  behaviour to satisfy a number. Never game the count.

## 3. Commits

- **One to five meaningful commits per PR.** Each commit builds and its tests pass.
- **Squash merge.** `main` receives one commit per PR, subject `type(scope): summary (#n)`.
- Do not rewrite history that has been pushed or reviewed. Rewriting an unpublished
  local branch is allowed.

## 4. Branches

- **New branches are authorized when a PR needs one**, and only for a properly scoped
  unit of work. Name it `type/short-topic`.
- **Never create speculative branches.** A branch exists only for work that is about
  to be committed, or that is preserved on purpose and recorded in the handoff.
- Keep local work that is not ready in a named local branch. Do not push it.
- Delete the branch and its worktree after merge.
- **Worktrees:** do not create new worktrees. Remove a worktree when its work is merged
  or the owner has said it may go.

## 5. Lifecycle, gates and CI cost

- **Open as draft.** Mark ready only after the local gates pass and the PR body is complete.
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
- **Push once per review round.** Batch review fixes into one commit. Do not push
  progress updates or every incremental edit.
- **GitHub CI is manual** (`gh workflow run ci.yml --ref <branch>`). The workflow file is
  kept unchanged apart from its triggers, and its header shows how to restore them. Run it
  for releases, for financial/auth/infrastructure PRs, and when `verify:full` cannot
  complete a step locally. CodeQL and other security scanning stay automatic.
- Do not add workflows unless one is necessary. Do not bypass financial or security gates.
- **Test first.** A behaviour change includes a test that fails before the fix and
  passes after. The PR names it.
- **Verify before claiming.** Report command output, not memory. Say "untested" when
  something is untested.

## 6. Merging

- **Routine PRs:** merge only when `verify:full` reports `PASS` for the exact head commit
  with a clean tree (`verify:status` shows VALID, commit equals the PR head), review
  comments are resolved, and browser verification is done for UI changes. Paste the
  stamp summary (commit, result, step list with test counts) into the PR before merging.
- **Financial, blockchain, ASA, auth, infrastructure and migration PRs** (and #302):
  additionally need a green manual GitHub CI run on the exact head and the gates below.
- Never merge a failed, incomplete, stale or unverified change.
- **The owner approves each merge** unless the owner has separately authorized it.
- Funds, ASA, auth and mint changes need the independent review recorded in
  `docs/audits/` before merge. MainNet stays blocked until `/mainnet-gate` and
  `algo-auditor` pass. Neither gate is implied by a green build.

## 7. Agent coordination (shared checkout)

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
- a third open PR;
- merging a PR unless separately authorized.

Proceed without approval for: code, local testing, browser verification, bug fixes,
documentation, performance work, UI work, necessary development branches, and focused
draft PRs within the two-PR limit.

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
