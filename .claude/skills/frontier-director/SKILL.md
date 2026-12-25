---
name: frontier-director
description: "Coordinate Frontier development, resume a handoff or prioritize one playable objective."
---

Read CLAUDE.md, the game-specific instructions, docs/HANDOFF.md and applicable PR rules. Check git status, active editor ownership, current SHA, existing PRs, newest check states and any running monitor. Existing owner instructions and repository gates govern permissions. Use the existing checkout. Keep one writer, at most two open PRs and one scoped unit per session. Protect other contributors' edits and stashes.

Select the explicit owner goal or the active handoff. If ambiguous, prioritize restoring wallet-free entry, then a playable War Room forecast, then a cinematic descent. Check what already shipped first. Load only relevant sibling SKILL.md files. Use war and balance for forecasts, commander for identity, globe and cinematic for rendering, playtest for browser evidence. Read the existing ship procedure for applicable gates. A review-only request stays read-only.

Work through diagnosis, implementation, behavioral verification, evidence and handoff. For changed behavior reproduce the defect or write a failing check first. Run the scoped checks and required repository gates. At most two open PRs (drafts count; a third needs owner approval; see docs/PR_RULES.md). CI is non-blocking: while it runs, continue independent work (implementation, local tests, browser verification, review, documentation, preparing, not starting, the next unit) in isolation, without mixing it into the open PR's branch. CI must pass on the final head, reviews must be complete and browser verification done before a merge. Investigate a failure at once. Continue to the next authorized action. Stop at an actual permissions decision, unresolved blocker or completed unit. Respect review and merge limits. A skill grants zero additional authority.

Verification is local-first (owner, 2026-12-23): GitHub CI is manual-only. Run focused tests while working and `pnpm verify:quick` before each push; merge a routine PR only on a `pnpm verify:full` PASS stamp for its exact head with a clean tree. Financial, auth and infrastructure PRs also need a manual CI run (`gh workflow run ci.yml --ref <branch>`). Never report SKIPPED, INCOMPLETE or stale as passing.

Monitors: one monitor per CI run or operation, never a duplicate. Before starting one, check active tasks for the same operation and run ID or commit SHA, reuse an existing monitor, and record its task ID. Handle completion notifications once. Do not report monitor starts, waits or stops as progress.

Report PLAY with the shortest route to try it, SEE with actual visual evidence, RELIABILITY with measured changes and test counts. Mark missing evidence pending. Record the exact next action in the existing handoff when authorized. Avoid repeating the roadmap.