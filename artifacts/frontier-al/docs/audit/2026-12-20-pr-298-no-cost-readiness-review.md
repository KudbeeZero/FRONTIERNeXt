# PR #298 no-cost readiness review — 2026-12-20

## Scope and cost

This follow-up reviews the working tree on `feat/living-territory`, based on PR #298 head `ba03492898df02bcf200058b507ddcb69bc65c7a`. No paid service was used. No `.env` or `.local` secret values were read. No database, chain, or account was accessed. At the time of review, these changes were local and uncommitted; nothing had been pushed or merged.

`gitleaks` and `trufflehog` are unavailable. A redacted heuristic scan found no high-confidence credential patterns in added tracked diff lines; this is not a substitute for a dedicated secret scanner.

## Test-first fixes

| Finding | Failing-first result | Fix and passing result |
| --- | --- | --- |
| ASCEND auto-creation ignored `forceNew=false` on non-LocalNet | `asa-bootstrap.spec.ts`: 3 failed; creation path was reached instead of the expected refusal (`unexpected ASA creation path`). | MainNet never creates an ASCEND ASA; TestNet refuses implicit creation; LocalNet can bootstrap its disposable first ASA. Focused run: **4/4 passed**. |
| Invalid network name and missing MainNet endpoint/ASA pin were accepted by config validation | `environment.spec.ts`: **2 failed, 16 passed**. | Validate network names; require explicit MainNet ALGOD/INDEXER URLs and a pinned ASCEND ID. Focused run: **18/18 passed**. Explicit endpoint network identity remains unverified. |
| Payment accepted Indexer confirmation without algod confirmation | `commander.spec.ts`: **2 failed, 16 passed**; the payment resolved as `{ amountMicroAlgo: 500000 }` when algod was unconfirmed or unavailable. | Require algod to confirm the same transaction ID at the same positive round; fail closed on algod errors. Added a positive-but-mismatched round case. Focused run: **19/19 passed**. |
| Local DB verifier selected its shell from `ComSpec` | `transferQueuePostgresRunner.spec.ts`: **1 failed** because the script contained `process.env.ComSpec`. | Launch the installed Vitest CLI through `process.execPath` with an argument array and `shell: false`. Focused run: **1/1 passed**; CLI path resolution was separately verified under Node 24. The DB verifier itself was not run. |

## Independent review and remaining readiness concerns

A separate read-only AI reviewer confirmed the ASA bootstrap and payment-finality source fixes. Its overall result was **CONCERNS, not PASS**. It explicitly cannot certify the repo's named `algo-auditor` gate.

| Area | Result | Evidence / limit |
| --- | --- | --- |
| MainNet chain endpoints | **CONCERN** | Startup now requires explicit `ALGOD_URL`, `INDEXER_URL`, and `ASCEND_ASA_ID` for MainNet, and rejects unknown network names. It does not verify that explicitly configured endpoints actually belong to MainNet. Deployed endpoint values were not inspected. |
| ASCEND asset identity | **CONCERN** | MainNet requires a pinned ID and startup rejects new ASA creation. The configured ID's on-chain identity was not verified. |
| Payment finality | **SOURCE FIXED; REAL CHAIN UNTESTED** | Tests require matching positive confirmation rounds from Indexer and algod. No real transaction was checked. |
| Transfer queue | **LOGIC/DB TESTED WITH LIMITS** | Prior logic and disposable-Postgres tests passed with chain calls stubbed. Real LocalNet opt-in, transfer, reconciliation, crash recovery, and claim-route balance effects remain untested. Deployed legacy `failed/not_opted_in` row count is unknown. |
| Migrations | **BLOCKER** | Migration 0017 remains a manual prerequisite in the deployment checklist. No target DB was supplied or changed; production migration state is unknown. |
| CodeQL review threads | **3 UNRESOLVED** | The `ComSpec` issue is fixed in the working tree. The independent review found lines 29 and 185 read repository-owned migration/read-only SQL, with no external input path. The threads have not yet been resolved. |
| Required auditor gate | **BLOCKER** | No `algo-auditor` tool or skill is installed. The free independent AI review is evidence, not a formal `algo-auditor PASS`. |

## Verification

- Full serial server suite: **99 files passed, 10 skipped; 873 tests passed, 49 skipped**.
- `corepack pnpm run check`: **exit 0**.
- `check` regenerated `client/src/components/mission-control/generated.ts`; it was restored to HEAD. The regular checkout initially hit `index.lock: Permission denied`; no Git process or lock file was present, and the restore succeeded with elevated file access.
- No LocalNet, TestNet, MainNet, production DB, or migration was used in this follow-up.

## Gate decision

No paid service is needed for the repo's local, read-only gates. Do not merge or deploy on the current evidence: actual MainNet endpoint/asset identity, target migration state, real chain behavior, unresolved CodeQL threads, and the formal `algo-auditor PASS` remain open.
