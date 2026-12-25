# 2026-12-25 — HALT_DB covers startup drains

- Found via an Upstash Box trial: with `HALT_DB=true` the mint-retry worker still queried the DB once at boot. The ASCEND transfer worker has the same shape.
- Fix: `isDbHalted()` early return inside `drainPlotMintRetries` and `drainAscendTransfers`. Tests: `server/services/chain/haltGuard.spec.ts` (failed first).
- Checks: `verify:quick` PASS; `test:server` 1336 passed; `test` 782 passed.
- Branch `claude/relaxed-franklin-tqyz4z`; **no PR opened**: #360 and #302 are already open, so a third unstacked PR needs owner approval. Merge also needs the independent review (funds lane).
- Also learned: Upstash Box is aarch64 and `pnpm-workspace.yaml` overrides strip arm64 native binaries, so the repo does not install there unmodified.
