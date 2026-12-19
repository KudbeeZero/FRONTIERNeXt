# Self-audit — fix/passive-influence-repair

**Verdict:** PASS (checks green locally; CI to confirm)

## Claims vs evidence
- ✅ Repair runs without a battle being due — `passive-repair.spec.ts` "heals a damaged plot when no battle is due" failed before, passes after. DbStorage checked with a faked clock on a local Postgres.
- ✅ Restores the plot's daily rate however often it is ticked — same spec (hourly ticks over 2 days: +4 at rate 2); same on Postgres.
- ✅ No catch-up jump from old activity timestamps — spec + Postgres probe (50 stays 50 after 5 minutes on a plot idle for longer).
- ✅ Caps at 100; unowned and AI plots untouched — spec.

## Behavior change
- Before: repair ran only when a battle resolved, and added `rate × time since last mine/claim` each time.
- After: at most once a minute, +`influenceRepairRate`/day (column default 2; Bunker +5), player plots only.
- Healing is slower than what a battle-triggered pass could do before. Owner chose 2/day.
- Points land on fixed clock boundaries (rate 2: 00:00 and 12:00 UTC), because `influence` is an integer.
- MemStorage had no passive repair at all; it now follows the same rule.

## Tests
Server 725 passed / 26 skipped; client 559; `check` 0; `coverage:server` passed.
`test:server:db` not run locally (CI runs it; no DB spec covers repair).

## Scope creep
None. No schema or migration change.

## Untested assertions
- Retry-after-failure path (window restored; updates are in one transaction) has no test.

## Security
No funds, ASA, transfer or auth code. Influence gates in-game ASCEND accrual (threshold 20), unchanged.

## What I could NOT verify
- Production. Time the server is down (or the last minute before a restart) earns no repair.
