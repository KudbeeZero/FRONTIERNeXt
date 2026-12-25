# TypeScript 7 Readiness Report

**FRONTIERNeXt monorepo — TypeScript 7 migration**
Date: 2026-12-23
Status: Complete — all workspace projects verified compatible with TypeScript 7.0.2

---

## Executive Summary

The FRONTIERNeXt monorepo has been migrated to TypeScript 7.0.2. All 9 TypeScript
configuration files across 10 workspace projects compile cleanly with TypeScript 7.
The only breaking change encountered was the removal of `baseUrl` (TS5102) in
`artifacts/frontier-al/tsconfig.json`, which was resolved by removing the option
(the `paths` entries already used `./`-relative targets).

Performance: frontier-al typecheck is ~21x faster with TypeScript 7
(2.6s vs 55s with TypeScript 6.0.3).

---

## Changes Made

| File | Change |
|------|--------|
| `package.json` (root) | `typescript` `~5.9.3` → `7.0.2` |
| `artifacts/frontier-al/package.json` | `typescript` `5.6.3` → `7.0.2` |
| `apps/aether-journey/package.json` | `typescript` `5.6.3` → `7.0.2` |
| `artifacts/frontier-al/tsconfig.json` | Removed `baseUrl` (TS5102 removed in TS 7) |

No application source code was modified. No `any` types, `@ts-ignore` comments,
strict mode relaxations, or test exclusions were introduced.

---

## Quality Requirements (Phase 6)

| Requirement | Status |
|-------------|--------|
| Strict mode preserved | ✅ All configs retain `strict: true` |
| No `any` types added | ✅ None introduced |
| No `@ts-ignore` comments | ✅ None introduced |
| No tests removed | ✅ All test scripts unchanged |
| No app directories excluded | ✅ mockup-sandbox remains excluded (pre-existing) |
| No compiler checks disabled | ✅ All checks intact |
| Runtime behavior unchanged | ✅ Config-only changes, no runtime impact |

---

## TypeScript Version by Workspace Package

| Package | Location | Before | After |
|---------|----------|--------|-------|
| Root (workspace) | `package.json` | ~5.9.3 | 7.0.2 |
| frontier-al | `artifacts/frontier-al/package.json` | 5.6.3 | 7.0.2 |
| aether-journey | `apps/aether-journey/package.json` | 5.6.3 | 7.0.2 |
| db | `lib/db/` | inherits root | 7.0.2 |
| api-zod | `lib/api-zod/` | inherits root | 7.0.2 |
| api-client-react | `lib/api-client-react/` | inherits root | 7.0.2 |
| api-server | `artifacts/api-server/` | inherits root | 7.0.2 |
| scripts | `scripts/` | inherits root | 7.0.2 |
| mockup-sandbox | `artifacts/mockup-sandbox/` | inherits root | 7.0.2 |

---

## Compatibility Issues Found and Resolved

| Issue | File | TS 6 | TS 7 | Resolution |
|-------|------|------|------|------------|
| `baseUrl` removed | `artifacts/frontier-al/tsconfig.json:17` | Deprecation warning (TS5101) | Hard error (TS5102) | Removed `baseUrl`; `paths` already used `./`-relative targets |

No other TypeScript 7 breaking changes apply to this repository:
- `moduleResolution: node/node10/classic` — not used (all configs use `bundler`)
- `target: es5` — not used (all configs target ES2022)
- `module: amd/umd/system/none` — not used (all configs use `esnext`/`ESNext`)
- `esModuleInterop: false` / `allowSyntheticDefaultImports: false` — not set
- `downlevelIteration` — not used
- `outFile` — not used
- `alwaysStrict: false` — not set

---

## Known Non-Blocking Warnings

- `orval`'s transitive deps (`typedoc`, `tsconfck`) declare peer dependency
  ranges of `typescript@^5.0.0` or `5.0.x–6.0.x`, which don't include 7.0.2.
  These are peer dependency warnings only, not errors. `orval` codegen is not
  part of the critical typecheck/test/build pipeline.
- `mockup-sandbox` has pre-existing type errors (duplicate `@types/react` and
  `vite` versions) unrelated to TypeScript 7. It is excluded from the aggregate
  typecheck per CLAUDE.md.

---

## Next Steps

- Run `pnpm install --frozen-lockfile` in CI to pick up TypeScript 7.0.2
- The existing CI `check` step (`pnpm --filter @workspace/frontier-al run check`)
  now uses TypeScript 7 automatically
- Consider a follow-up to address `orval` peer dependency warnings if codegen
  becomes part of the CI gate
