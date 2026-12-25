# 2026-12-21 — Duplicate-ASA guard for plot mints

**Branch:** `fix/duplicate-asa-plot-mint` (from `origin/main` `96b0855`)
**Audit:** `docs/audits/fix-duplicate-asa-plot-mint.md` — verdict **CONCERNS**, funds/ASA lane.

## What changed
- `server/services/chain/plotAssetLookup.ts` (new, pure): finds a plot's existing ASA by exact name + URL suffix; decides `exists` / `clear` / `unverified` (fail-closed).
- `server/services/chain/land.ts`: `mintLandNft` checks the chain before creating. Reuses an existing ASA; refuses on `chain_unverified`.
- Tests: `plotAssetLookup.spec.ts` (new); `land.spec.ts` (2 new tests; indexer stub added to its mock).

## Verification
- Failing-first: confirmed before implementation.
- `tsc` exit 0. Server 920 passed / 49 skipped / 0 failed (CI-equivalent env). Client 624 passed.
- Not tried against a real node, indexer or TestNet.

## Incidents this session
- A `git stash` ran while a background test run was in progress. Restored straight away; the diff was verified intact, and the overlapping run was discarded.
- The shell's `DATABASE_URL` pointed at a hosted Neon database (`neondb`). Test runs connected to it before I unset the variable. Whether rows were written is **not verified**; owner to check.

## Next
- Owner: the independent-auditor pass for this PR (`USE_INDEPENDENT_AUDITOR=1`), and the outage-refund decision.
- Then: weapon ASAs, commander retry after a plain `failed` row, and indexer-lag mitigation.
