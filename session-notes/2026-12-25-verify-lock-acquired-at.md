# Verify lock: date the lock from when it is taken (2026-12-25)

## Problem
`scripts/verify.mjs` builds its lock record (`startedAt`) once, before it starts waiting, and
`tryAcquire` wrote that record unchanged. The age check treats a holder whose `startedAt` is older than
`MAX_AGE_MS` (2 h) as stale, even when its process is alive (to survive a reused PID).

Consequence: a run that waited a long time for the lock was dated from when it began waiting. Once its
wait plus run time passed 2 h, a third run would take the lock over from a live run and the two would
overlap, which is the failure #351 exists to prevent. Observed harmlessly on 2026-12-25: Kilo's lock read
`since 07:12:38`, while the previous run held the lock until about 07:14:17.

## Change
- `scripts/verifyLock.mjs`: `tryAcquire` writes `startedAt` as the time it takes the lock (`now`).
- `script/guards/verifyLock.spec.ts`: new test (a run that began waiting more than 2 h ago takes the lock;
  its record is dated now; a third run one second later waits). The max-age test now ages the holder
  through the `now` it acquired at, since the caller's `startedAt` is no longer written as given.

## Evidence
- Failing first: the new test failed on `main` (record dated `2026-12-24T22:59:59.999Z`, expected
  `2026-12-25T01:00:00.000Z`); after the change 6/6 pass.
- verify:full: see the PR.

## Limits
The waiting message still says "since" the holder's `startedAt`, which is now when it took the lock.
Runs from clones without #351 take no lock at all.
