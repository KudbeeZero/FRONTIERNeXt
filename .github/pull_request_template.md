<!--
Read docs/PR_RULES.md first. Fill every section, or say in one line why it does not apply.
Evidence beats claims: paste command output, stamps, paths. Mark anything unchecked "not verified".
-->

## Summary
<!-- One paragraph: what the player, operator or agent gets, why now, and where a reviewer should look first. -->

## Stack
- Position: <!-- "standalone" or "stack n/m" (docs/PR_RULES.md §1) -->
- Base branch: `<main | branch of the PR below>` · Depends on: <!-- #nnn or "none" --> · Next in stack: <!-- #nnn or "none" -->
- Concern (one): `<area>` · Plan reference: <!-- e.g. FRONTIER_AI_CIVILIZATION_PLAN.md AI-04 -->

## What changes (PLAY / SEE / RELIABILITY)
- **PLAY**: what can be played or used now, and the shortest route to try it (or "pending").
- **SEE**: screenshots or recording paths, desktop and mobile, before and after (or "pending").
- **RELIABILITY**: what measurably changed (tests added, counts, timings, query counts).

## Failing-first evidence (required for any behaviour change)
- Test added before the change: `<file> › <test name>`
- Failing run: <!-- command + failure line -->
- Passing run: <!-- command + pass count -->

## Local gates (no CI needed for routine PRs)
| Gate | Command / method | Result |
|---|---|---|
| Quick | `corepack pnpm verify:quick` | <!-- PASS / INCOMPLETE + step list --> |
| Full, on the final head | `corepack pnpm verify:full` → `verify:status` | <!-- commit `<sha>`, PASS, test counts --> |
| Browser (UI, globe, camera, menus) | <!-- URL, viewports, session type --> | <!-- PASS / PASS-PENDING-MANUAL / not applicable --> |

SKIPPED is not PASS. A stale stamp is not PASS.

## Security pass (local, `/security-pass` checklist)
- [ ] No secret, mnemonic, token or connection string in the diff, logs, screenshots or commit messages
- [ ] Tests cannot reach a hosted database (`env -u DATABASE_URL -u NEON_DATABASE_URL`; docs/DATABASE_TEST_ISOLATION.md)
- [ ] No client-trusted input decides identity, ownership, price or payment
- [ ] Server-side authorisation on every new or changed route (own 200, other 403, anonymous 401)
- [ ] Input validated (zod) and rate-limited where a route is public
- Findings and fixes: <!-- "none found" or a list, each with its test -->

## Architecture pass (local)
- [ ] Logic lives in the central module for its concern; no second copy (e.g. db.ts and mem.ts in step)
- [ ] Rules are pure, deterministic functions with injected time and randomness
- [ ] New behaviour is behind a flag that defaults off, with a documented way to enable it locally
- [ ] Writes that must be atomic are one statement or one transaction (no check-then-insert)
- [ ] Hot-path cost measured, not assumed: <!-- queries, rows, ms before/after -->
- Size: <!-- paste `git diff --numstat <base>...HEAD | awk '{a+=$1; d+=$2} END {print a" added, "d" deleted, "a+d" changed"}'`; target 800, cap 1,500 -->

## Data, configuration, rollback
- Migration: <!-- file, additive?, applied where; or "none". Migrations need owner approval. -->
- Env vars / flags (names and defaults): <!-- or "none" -->
- Rollback: <!-- flag off + revert commit, or exact steps -->
- Compatibility: <!-- old client vs new server, new client vs old server -->

## Funds, ASA, auth and mint
<!-- "Not touched", or: files on the money path, independent review in docs/audits/, manual CI run id, mainnet impact (must be none). These PRs never join a stack. -->

## Craft
<!-- What makes this better than the obvious version: the detail a player notices, down to the pixel,
     or the property no one else guarantees (determinism, exact conservation, provable fairness). One or two lines. -->

## Limitations and follow-ups
-

---
Commits: <!-- each builds and passes its tests; list `<sha> <subject>` -->
Prepared under docs/PR_RULES.md. Anything without evidence above is marked "not verified".
