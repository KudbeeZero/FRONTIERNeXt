# Audit: fix/railway-preview-walletless-testnet

**Verdict: CONCERNS** — local checks pass; Railway runtime verification, manual GitHub CI, and the required independent review for the chain/security lane are still pending.

## PR / branch / commit

- PR: [#373](https://github.com/KudbeeZero/FRONTIERNeXt/pull/373), draft.
- Branch: `fix/railway-preview-walletless-testnet`.
- Implementation commits: `2a08427f7ffbdf234b9c6598720d713296cbd952` (walletless TestNet boot) and `192b632142f09d3575125d84953b6abd58371f89` (Railway same-origin routing).

## Claims vs. evidence

- ✅ A production TestNet server can boot with both Algorand admin credentials absent: `artifacts/frontier-al/server/services/chain/client.ts:114-124` checks explicit `ALGORAND_NETWORK=testnet`, warns that chain-admin features are disabled, and retains the production throw for all other missing-key cases.
- ✅ MainNet and partial wallet credentials still fail closed: the production throw is at `artifacts/frontier-al/server/services/chain/client.ts:120`; `artifacts/frontier-al/server/services/chain/client.spec.ts:99-111` covers MainNet and a partial credential.
- ✅ Railway service domains now resolve APIs and WebSockets to the same origin: `artifacts/frontier-al/client/src/lib/backendOrigin.ts:18-25` and `:42-50`; the test covers the Railway host at `backendOrigin.spec.ts:10-16`, `:38-45`, and `:58-68`.
- ✅ No faction AI code or governance settings changed: the code diff is limited to chain startup, backend origin resolution, tests, and `ENV_VARS.md:8-9`. Railway preview is configured with `AI_ENABLED=false`; runtime behavior remains to be observed after startup.
- ⚠️ A running globe is not yet demonstrated: a previous preview deployment passed healthcheck but its browser still showed a connection error because the client had fallen back to Fly. The latest host-routing code has not yet been deployed.

## Tests

- `corepack pnpm --filter @workspace/frontier-al exec vitest run --config vitest.server.config.ts server/services/chain/client.spec.ts` — 1 file passed, 9 tests passed.
- `corepack pnpm --filter @workspace/frontier-al run test:server` — 154 files passed, 23 skipped; 1,508 tests passed, 189 skipped.
- `corepack pnpm --filter @workspace/frontier-al run test` — 141 files passed; 985 tests passed, 0 skipped.
- `corepack pnpm --filter @workspace/frontier-al exec vitest run client/src/lib/backendOrigin.spec.ts` — 1 file passed, 8 tests passed.
- `corepack pnpm --filter @workspace/frontier-al run check` — passed (`tsc`).
- Runtime: Node 24.24.0 / pnpm 10.33.0; package requires Node 22.x. The earlier exact frozen install could not run its POSIX `sh` preinstall hook from PowerShell; `corepack pnpm install --force --frozen-lockfile --ignore-scripts` completed before these checks.
- The test/typecheck hooks regenerated `client/src/components/mission-control/generated.ts` and `testTotals.json`; those generated diffs were restored before audit.

## Scope creep

- None. Changes cover walletless TestNet startup (`client.ts:114-124`), backend origin routing (`backendOrigin.ts:18-25`), their tests, and `ENV_VARS.md:8-9`. The remaining files are the required audit and local session note. Railway preview config also sets `VITE_API_URL` to its service domain.

## Untested assertions

- Railway startup, the public `/health` response, developer entry, phone globe rendering, and the post-login game flow still need runtime verification. Current preview URL: `https://frontier-game-preview.up.railway.app`.
- GitHub CI has not run on a PR yet.

## Security

- Severity: review required. The change relaxes a production startup requirement for TestNet only. MainNet and partial credential configurations retain the fail-closed path. Chain-admin operations have no signing wallet while both variables are absent.
- The independent security review required by the repository's chain/auth lane has not happened. Do not merge until that review and manual CI pass.

## What I could NOT verify

- No live Algorand transaction or admin operation was run.
- No independent review or GitHub CI result is available yet.
- Railway health passed for the prior build, but the same-origin code in implementation commit `192b632142f09d3575125d84953b6abd58371f89` still needs a fresh deploy and browser confirmation.
