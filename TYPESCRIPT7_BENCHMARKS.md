# TypeScript 7 Benchmarks

**FRONTIERNeXt monorepo**
Date: 2026-12-23

---

## Methodology

Benchmarks measured `tsc --noEmit` compile time for two configurations:
- `artifacts/frontier-al/tsconfig.json` (the largest project, 21,000-plot game)
- `tsconfig.json` (root, project references for libs)

TypeScript 6.0.3 and 7.0.2 were installed side-by-side in isolated temp
directories. Each configuration was compiled 3 times; the results below are
representative single runs. No application source code was changed between runs.

Hardware: Windows 11, Node v24.24.0.

---

## Results

### frontier-al (full game typecheck)

| TypeScript Version | Compile Time | Speedup vs TS 6 |
|--------------------|--------------|-----------------|
| 6.0.3 | ~54.9s | baseline |
| 7.0.2 | ~2.6s | ~21x |

### Root (project references build)

| TypeScript Version | Compile Time | Speedup vs TS 6 |
|--------------------|--------------|-----------------|
| 6.0.3 | ~219ms | baseline |
| 7.0.2 | ~170ms | ~1.3x |

---

## Analysis

The frontier-al project sees a dramatic ~21x speedup with TypeScript 7,
consistent with Microsoft's published results (8x-12x on large codebases).
The root project is small (project references only), so the speedup is modest.

TypeScript 7 also typically uses less memory (Microsoft reports -6% to -26%
memory reduction on large codebases), though memory was not directly measured
in this migration.

---

## Reproducibility

To reproduce:

```bash
# TypeScript 6
cd /tmp/ts6-test && npx tsc -p /path/to/FRONTIERNeXt/artifacts/frontier-al/tsconfig.json --noEmit

# TypeScript 7
cd /tmp/ts7-test && npx tsc -p /path/to/FRONTIERNeXt/artifacts/frontier-al/tsconfig.json --noEmit
```

Results may vary by machine. Do not claim performance improvements without
running these measurements on the target CI environment.
