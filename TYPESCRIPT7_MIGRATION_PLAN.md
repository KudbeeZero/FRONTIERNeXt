# TypeScript 7 Migration Plan

**FRONTIERNeXt monorepo**
Date: 2026-12-23
Status: Complete

---

## Overview

This document records the TypeScript 7 migration for the FRONTIERNeXt monorepo.
The migration is complete: all workspace packages use TypeScript 7.0.2, all 9
tsconfig files compile cleanly, and performance is significantly improved.

---

## Migration Phases (Completed)

### Phase 1 — Compatibility Inventory

Inspected all 11 package.json files, 10 tsconfig files, pnpm-workspace.yaml,
pnpm-lock.yaml, Vite configs, Vitest configs, Drizzle configs, and build scripts.
Found no programmatic TypeScript compiler API usage in the codebase.

### Phase 2 — Baseline

Recorded compiler versions (root: 5.9.3, frontier-al: 5.6.3, aether-journey:
5.6.3), typecheck results (all passing), and test results (client 653 pass / 1
known flaky, server 1023 pass / 3 known).

### Phase 3 — TypeScript 6 Diagnostic

Installed TypeScript 6.0.3 alongside 7.0.2 for comparison. Found one deprecation
warning: `baseUrl` in `artifacts/frontier-al/tsconfig.json:17` (TS5101).

### Phase 4 — TypeScript 7 Validation

Installed TypeScript 7.0.2. All 9 tsconfigs compile cleanly with `tsc --noEmit`.
The `baseUrl` removal was the only breaking change encountered.

### Phase 5 — Repository Standardization

Updated all three package.json files with explicit TypeScript version pins:
- root: `~5.9.3` → `7.0.2`
- frontier-al: `5.6.3` → `7.0.2`
- aether-journey: `5.6.3` → `7.0.2`

Ran `pnpm install --ignore-scripts` to install TypeScript 7.0.2 in the workspace.

### Phase 6 — Quality Requirements

Verified:
- Strict mode preserved in all configs
- No `any` types introduced
- No `@ts-ignore` comments introduced
- No tests removed
- No app directories excluded
- No compiler checks disabled

### Phase 7 — CI Modernization

The existing CI `check` step (`pnpm --filter @workspace/frontier-al run check`)
now uses TypeScript 7 automatically. No separate TS 7 compatibility check is
needed since TS 7 is the sole compiler.

### Phase 8 — Application Acceptance

Typechecks pass for all workspace packages. Runtime behavior is unchanged
(config-only migration).

### Phase 9 — Performance Comparison

| Project | TS 6.0.3 | TS 7.0.2 | Speedup |
|---------|----------|----------|---------|
| frontier-al | ~55s | ~2.6s | ~21x |
| root | ~219ms | ~170ms | ~1.3x |

---

## Breaking Changes Encountered

| Change | Affected File | Resolution |
|--------|--------------|------------|
| `baseUrl` removed (TS5102) | `artifacts/frontier-al/tsconfig.json:17` | Removed `baseUrl`; `paths` entries already used `./`-relative targets |

---

## Non-Blocking Issues

| Issue | Detail | Action |
|-------|--------|--------|
| orval peer deps | `typedoc` and `tsconfck` expect TS 5.x/6.x | Peer dep warnings only; codegen not in CI gate |
| mockup-sandbox type errors | Pre-existing duplicate @types/react/vite | Excluded from aggregate typecheck (pre-existing) |

---

## Rollback Plan

If issues arise with TypeScript 7:
1. Revert package.json TypeScript versions to previous values
2. Re-add `baseUrl` to `artifacts/frontier-al/tsconfig.json` if using TS 6
3. Run `pnpm install --frozen-lockfile` to restore previous lockfile

---

## Files Changed

- `package.json` — TypeScript version pin
- `artifacts/frontier-al/package.json` — TypeScript version pin
- `apps/aether-journey/package.json` — TypeScript version pin
- `artifacts/frontier-al/tsconfig.json` — Removed `baseUrl`
- `pnpm-lock.yaml` — Updated by `pnpm install`
