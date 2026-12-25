# 2026-12-25 — one verify:full at a time on this machine

## Problem

Several agents run `verify:full` from separate clones on one computer. When two or three runs
overlapped, tests that pass alone hit their time limits and every run failed:

| test | limit | time under overlap |
|---|---|---|
| `server/dbHalt.db.spec.ts` | 5 s | 5.08 s (fixed separately in #349) |
| `server/services/chain/client-port.spec.ts` | 5 s | 6.1 s |
| `server/services/chain/asset-lookup.spec.ts` | 5 s | 5.15 s |
| `client/src/lib/browserSafeShared.test.ts` | 5 s | 19.3 s |

Measured on the same machine (MEASURED, one run each): the server-test step took 348.9–358.1 s
under overlap and 65.6 s alone; a whole `verify:full` took 1,732 s under overlap and 474 s alone
(#350 on `3b630c9`).

## Change

- `scripts/verifyLock.mjs` (new): a lock file at `~/.frontier/verify.lock`, created with `O_EXCL`.
  The home directory is used because agents' shells can set `TEMP` differently. A holder whose
  process has exited, or that is older than 2 hours (a reused PID), is stale and is taken over.
  Only the holder can release it.
- `scripts/verify.mjs`: `full` and `release` take the lock before their first step and wait,
  printing the holder's clone, PID and start time once a minute. It is released on exit, including
  Ctrl-C. The stamp records `lockWaitedSeconds`; `seconds` still counts only the run itself.
  `quick` and `status` do not take the lock.

## Evidence

- Failing first: `artifacts/frontier-al/script/guards/verifyLock.spec.ts` failed (module missing);
  after the change, 5/5 pass.
- Mutant: treating a dead holder as live (age check only) fails "takes over from a run whose
  process has exited".
- Real run: with a lock held by a live PID, `node scripts/verify.mjs full` printed
  `[verify] waiting: another full run holds the machine (lock-test, pid 9196, ...)` and did not
  start any step. `verify.mjs status` is unaffected.

## Limits

- A run that started before this change does not take the lock; the lock helps only once every
  clone has merged `main`.
- Two waiters that both find a stale lock at the same instant could both start. The window is a
  few milliseconds every 15 s; not proven impossible.
