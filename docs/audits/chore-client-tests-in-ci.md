# Audit — run the client specs in CI

**Verdict: PASS** (self-audit, non-funds test-config unit)

## PR / branch / commit
Branch `chore/client-tests-in-ci`, based on `a6b9043`. PR #282; code commit is the first commit on the branch.

## Claims vs evidence
| Claim | Evidence | Status |
|---|---|---|
| CI's client step now picks up specs under `client/tests` and `client/src/**/*.spec.*` | `artifacts/frontier-al/vitest.config.ts` `test.include` | ✅ |
| `@assets` resolves in tests as it does in the app build | `vitest.config.ts` `resolve.alias`, same path as `vite.config.ts` | ✅ |
| Suite grew from 2 files / 17 tests to 80 files / 544 tests | baseline and new config run on the same tree | ✅ |
| `battle-planner-page.spec.tsx` was stale (stubbed `globalThis.txnlab`, which the page never reads) | spec diff; failed with "useWallet must be used within a WalletProvider" | ✅ |
| `/battle-planner` cannot render the planner | `pages/battle-planner.tsx` calls `useCurrentPlayer()`; throwaway probe with connected wallet + matching player rendered "Connect your wallet" | ✅ reproduced, NOT fixed here |

## Tests
- `check` exit 0.
- `test:server` with `--coverage`: 76 files passed, 8 skipped; 719 tests passed, 26 skipped; lines 94.54%.
- `test`: 80 files / 544 tests passed.
- Local runs used a scratch copy of the repo: `pnpm-workspace.yaml` excludes the Windows esbuild/rollup/lightningcss/oxide binaries, so those four exclusions were removed there only, with `--no-frozen-lockfile`. Node 24 locally, Node 22 in CI.

## Scope creep
Also covers `client/src/**/*.spec.ts` (same never-run bug). Files: `vitest.config.ts`, one spec, baton, this audit, session note.

## Untested assertions
The page spec covers only the loading state.

## Security
No funds, ASA, auth, secret or input-validation lines.

## What I could NOT verify
CI on the PR head (see PR checks). Linux behavior of the newly included specs before CI runs.
