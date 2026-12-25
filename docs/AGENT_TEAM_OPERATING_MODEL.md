# FRONTIER — three-agent operating model

Owner direction, 2026-12-25: Claude 1 leads. Claude 2 and Kilo work concurrently on distinct packages of the same coherent PR. No new worktrees or disruption to active sessions. The role cards are entry points, not new authorities. The first [Project Continuum local pilot](./CONTINUUM_LOCAL_PILOT.md) compares the actual preserved mathematical engine with the existing pure game reference in the local Territory Lab; prior private research stays private. [Viewport optimization](./CONTINUUM_VIEWPORT_PILOT.md) is a later, separate unit.

| Agent / assigned model | Best use | Owns |
|---|---|---|
| [Claude 1](../CLAUDE1.md) / Opus 5.5 | architecture, complex judgment, integration, review | milestones, contracts, integration branch, merges |
| [Claude 2](../CLAUDE2.md) / Sonnet 5.5 | iterative coding, gameplay systems, UI polish | assigned implementation and tests |
| [Kilo](../KILO.md) / Mercury 3 | fast iteration, QA, log triage, performance | evidence and assigned narrow changes/tests |
| [Codex](../CODEX.md) | optional independent review | only specifically assigned tasks; inactive by default |

These assignments are based on the owner's named models and vendor-published capabilities, not a measured ranking on FRONTIER. Opus is preferable for ambiguous sustained decisions; Sonnet is competitive in terminal coding and efficient for focused implementation; Mercury's low generation latency is useful in rapid feedback loops. Evaluate by actual accepted work, wall-clock time, cost if measured, regression coverage, rework and evidence quality. No provider selection here changes credentials, permissions or spend. References: [Opus 5.5](https://www.anthropic.com/claude-opus-5-5), [Sonnet 5.5](https://www.anthropic.com/claude-sonnet-5-5), [Mercury 3](https://www.inceptionlabs.ai/blog/introducing-mercury-3). Direct Mercury API access ends after [Dec 28, 2026](https://docs.inceptionlabs.ai/support/wind-down); verify Kilo's actual provider route and report continuity risk without changing it.

## 1. One milestone, one PR, parallel contributors

One PR can contain three separate bounded tasks if they serve one acceptance goal. For unrelated concerns use normal PR rules; do not hide unrelated financial or migration work in a general feature PR. PR limits, size caps, local gates and owner approvals in [PR_RULES.md](./PR_RULES.md) remain authoritative.

1. Claude 1 creates/owns the milestone integration branch off a verified base and records its SHA. Reserve one PR slot; if both independent slots are occupied, prepare commits and wait rather than creating a third without approval. No contributor opens an extra PR against main for this milestone. One lead PR is the public integration record.
2. Lead assigns scopes BEFORE changes. All contributors use existing separate clones (lead, claude2, kilo) and start from the same pinned base. Each writes a distinct contributor branch, e.g. `feat/commander-briefing-ui` and `test/commander-briefing-qa`. The lead can independently implement the shared contract/API on its integration branch. No agent writes directly to another branch or checks out a branch in another agent's clone. No new worktree. No duplicate clone for a PR.
3. File ownership is exclusive until explicitly released; a shared interface, schema, lockfile, generated file or handoff is assigned once. Parallel changes may develop against agreed interfaces. If the interface must change, the owner reports it and the lead coordinates a new commitment; avoid unplanned rebases. Agents can research or test in parallel even when an overlapping code package must queue.
4. Contributors use focused failing-first tests, quick verification before push, and commit their own changes. Freeze a handoff with exact SHAs. If blocked, report the blocker and continue unrelated assigned work. Kilo may provide evidence without a branch when read-only. Any branch containing private data, secrets or local-only evidence stays private.
5. Claude 1 reviews each patch relative to its original base and checks conflicts and ancestry against the integration branch and current main. Integrate only approved commits (e.g., cherry-pick reviewed commit SHAs onto the lead branch); record the source-to-integrated mapping and exact final SHA. Never force-push reviewed history, rebase a contributor's work, or change anyone's checkout. If an overlap requires coordination, pause that portion. The PR records all packages and their evidence, not just the last contributor's test.
6. After integration, sync in changes from current main in the lead workspace only, resolve conflicts, run final verification on the exact combined head once under the machine-wide lock, obtain required independent/manual/browser gates, and apply PR_RULES.md. Do not rely on passing per-agent tests alone. Only Claude 1 merges; no financial, migration, MainNet, deployment or paid action without its separate approval as applicable. Post-merge, record the exact merged commit, preserve audit SHAs and verify contributor work is included. Retarget dependent stacked PRs, remove only verified disposable merged branches following PR_RULES §4, and have agents fetch/sync their own existing clones at safe stopping points; dirty or active checkouts are left intact. Shared :5000 is updated by its designated owner only after a coordinated window, backup and any approved local migrations.

**Example:** one PR for a Commander briefing improvement: Claude 1 owns the response contract and backend integration; Claude 2 owns the briefing UI and its tests; Kilo owns browser regression probes and performance evidence (or an assigned test file). All three work concurrently; Claude 1 integrates and validates the combined result, then squash-merges after the applicable gates. No separate PR needed for the three packages.

## PR throughput and CI cost

Treat a complete milestone as the unit of delivery, not the individual agent. Reserve one reviewable integration PR for a coherent outcome, let contributors make small meaningful commits (roughly 3–10 commits per routine PR is only a planning guide), and include related regression, browser, performance and documentation evidence. Claude 1 batches reviewed contributor commits, pushes at meaningful checkpoints and squash-merges once eligible. Aim for ≤800 changed lines, normal ceiling 1,500, lead-justified allowance up to 1,800; above 1,800 split or get the owner's exception (canonical §2). Never hide unrelated/financial changes in a routine PR. [GitHub's PR guide](https://docs.github.com/en/pull-requests/get-started/pull-request-quickstart) supports updating an existing source branch with additional commits, not opening new PRs for each edit.

Full GitHub CI stays manual. Each agent does focused local tests and quick verification for its package; Claude 1 runs a single final full verification on the combined commit. Required manual CI, browser checks, financial/migration gates, independent review and automatic security scanning remain enforced under [PR_RULES.md](./PR_RULES.md). Do not start duplicate full runs or dispatch CI just because a contributor pushed. An invalidated final gate must be rerun; skip/stale is not PASS.

## 2. Assignment and handoff (lead owns record)

Use the PR body or the existing team handoff (before opening, the lead's own workspace note) as the coordination ledger. Do not have every agent edit HANDOFF.md. Record:

```text
Milestone / parent PR / integration branch:
Pinned common base SHA:
Goal / acceptance criteria / off-limits:
Package | agent | branch | editable paths | contracts/dependencies | status
Shared services: port, PID if known, owner, usage, planned stop/restart window
Full verification owner / lock status:
```

Every handoff reports the package, base SHA, full head SHA, changed paths, independent or self-review status, push status, focused/quick test command and result, browser checks and evidence locations, known gaps, running processes and their owner, and whether the package is ready for integration. Lead records integrated SHA and verifies final tree. STOP/WAIT is valid for an overlapping path or hazardous action; it is not a reason to kill another session or make a duplicate workspace.

## 3. Shared machine safety

- One writer per checkout; one lead-owned integration branch; one `verify:full` or `verify:release` machine-wide lock. Queue heavy builds and benchmarks. Do not bypass or delete locks, change shared environment variables, or run package installation inside another working clone.
- Only the service owner can stop/restart a process after confirming no dependent work is active. Do not assume a PID/child Postgres process is abandoned. Report resource concerns and suggest a coordinated fix; do not unilaterally terminate shared services.
- Keep the shared playtest database read-only for inspection. Use separate disposable test data, verify the DB safety guard and strip hosted DB variables. Set distinct ports for local test services; never overwrite shared build artifacts or a live game bundle. Respect owner privacy and all HARD RULES.
- Keep private research and evidence in their designated folders. No new worktree, destructive resets, forced cleanup, deleting another agent's work or branch, or stash manipulation. Report any cleanup separately and follow repo/owner rules.

## 4. Report real progress

Report PLAY, SEE, RELIABILITY for each milestone, not just a passing build. Distinguish report, simulation, local measured result and deployed behaviour. Report untested paths honestly; exact head and tree fingerprints matter. No shared process, provider, environment or production changes are authorized by this document.

## Continuum shared evidence

Use [the Continuum MCP plan](./CONTINUUM_MCP_PLAN.md) after the actual-engine pilot: shared immutable sanitized run IDs, local-only scoped tools, one authorized compute runner and no duplicate heavy tests. Claude 1 owns the run plan, Claude 2 consumes results for the Lab, Kilo independently verifies wake/cost/drift using [the density benchmark](./CONTINUUM_DENSITY_BENCHMARK.md). A separate Codex implementation assignment may deliver the MCP package to the lead; no separate merge authority. No tool may authorize game mutations or reveal private research.
