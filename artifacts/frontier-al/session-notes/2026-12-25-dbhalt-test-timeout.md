# 2026-12-25 — dbHalt spec: per-test timeout

**What:** `server/dbHalt.db.spec.ts` ("throws when HALT_DB=true even for a trivial query") now has a 30 s limit instead of the default 5 s. Test-only; no runtime change.

**Why (measured):** the test resets modules and imports `db.ts` fresh, so its time is the transform of `db.ts` and its imports, not the halt check.
- Alone on a quiet machine with a cold transform cache: timed out at 5,076 ms (transform 2.31 s).
- Same file alone, warm: 1.83 s with a 30 s limit.
- In `verify:full` it timed out in 3 of 29 logged runs (5,023–5,123 ms). The other specs usually warm the cache first.

The assertion is unchanged, and it still proves the kill switch rejects a trivial query.

**Verification:** the file alone passes (1.85 s); `verify:full` on the final head (see the PR).
