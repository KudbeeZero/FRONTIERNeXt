<!--
Every agent and every person follows this template. Read docs/PR_RULES.md first.
Delete an optional section only when it does not apply, and say so in one line.
-->

## Summary
<!-- One paragraph: what changes, why now, and what a reviewer should look at first. -->

## Type and scope
- [ ] feat  - [ ] fix  - [ ] refactor  - [ ] test  - [ ] docs  - [ ] ci  - [ ] chore  - [ ] security
- Scope (one concern only, see docs/PR_RULES.md §5): `<area>`
- Milestone or task reference: <!-- e.g. docs/FRONTIER_LIVING_WORLDS_MASTER_PLAN.md item, or "none" -->

## Size and commits (paste the output, do not estimate)
```
git diff --numstat origin/main...HEAD | awk '{a+=$1; d+=$2} END {print a" added, "d" deleted, "a+d" changed"}'
```
- Changed lines (excluding lockfiles and generated files): <!-- number -->
- Within the 400-line target? <!-- yes / no. If no, give the reason and why it cannot be split -->
- Commits (1 to 5, each builds and passes its tests):
  - `<sha>` `<subject>`

## Behaviour change and failing-first evidence
- What behaviour changes for a player, operator or agent: <!-- or "none" -->
- Failing test added before the fix (file and test name): <!-- required for any behaviour change -->
- The failing run, before the fix: <!-- command and the failure line -->
- The passing run, after the fix: <!-- command and the pass count -->

## Verification (exact commands and results, never from memory)
| Gate | Command | Result |
|---|---|---|
| Type check | `corepack pnpm --filter @workspace/frontier-al run check` | <!-- exit code --> |
| Server tests | `corepack pnpm --filter @workspace/frontier-al run test:server` | <!-- passed / skipped / failed --> |
| Client tests | `corepack pnpm --filter @workspace/frontier-al run test` | <!-- passed / failed --> |
| Browser (if UI) | <!-- URL, viewport(s), session type --> | <!-- result or "not run: reason" --> |

- CI: head commit `<sha>`, checks: <!-- pass / fail / pending, per check -->
- Not verified (say so plainly): <!-- e.g. not run against a real node, indexer or TestNet -->

## Visual evidence (required for any UI, globe, camera or menu change)
- Desktop before / after: <!-- paths or links -->
- Mobile before / after: <!-- paths or links -->
- Video or GIF of the change: <!-- path or link, or "not applicable" -->

## Funds, ASA, auth and mint (required when touched; otherwise write "not touched")
- Files touched on the money or ASA path: <!-- list -->
- Independent review record: `docs/audits/<branch>.md` <!-- link; verdict PASS required before merge -->
- Mainnet impact: <!-- must be "none" unless the mainnet gate has passed -->
- Replay, duplicate and refund behaviour (state the rule and the test that proves it):
- Reconciliation with the chain (how an uncertain outcome is resolved):

## Security checklist
- [ ] No secret, mnemonic, token or connection string in the diff, logs, screenshots or commit messages
- [ ] No hosted database reachable from tests (`docs/DATABASE_TEST_ISOLATION.md`)
- [ ] No new client-trusted input used for identity, ownership or payment
- [ ] Authorisation checked on the server for every new or changed route

## Data, configuration and deployment
- Database migration added: <!-- file name, or "none". Idempotent? Applied where (local / shared-dev / production)? -->
- Environment variables added or changed (names only, documented in `ENV_VARS.md`): <!-- or "none" -->
- Feature flags and defaults: <!-- default state, and where it is enabled -->
- Rollback plan: <!-- revert commit, or the exact steps -->
- Production impact: <!-- "none" is required unless the owner has approved a production change -->

## Documentation
- [ ] Behaviour docs updated in this PR, or "no behaviour change"
- [ ] Session note added when this PR completes a unit of work (`artifacts/frontier-al/session-notes/`)

## Known limitations and follow-ups
<!-- Be specific. Each follow-up gets an issue or a line in the master plan. -->
-

## Reviewer checklist
- [ ] I read the size and scope sections and they match the diff
- [ ] The failing test exists and fails before the fix (or the PR says why not)
- [ ] Verification is from the commands above, not claims
- [ ] Limitations are stated, and nothing unverified is described as working

---
Agent declaration: this PR was prepared under docs/PR_RULES.md. Claims without evidence above are marked "not verified."
