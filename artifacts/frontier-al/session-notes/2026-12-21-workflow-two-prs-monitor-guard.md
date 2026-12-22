# 2026-12-21 — Workflow: two open PRs, non-blocking CI, one enforced monitor per operation

Owner directive (2026-12-21), persisted in the live instruction files.

## Changes
- Two open PRs at most (drafts and #302 count; a third needs owner approval). The older "one open PR at a time" lines in `ship`, `closeout`, `end-session`, `handoff-audit`, `pr-gate`, `CLAUDE.md`, `docs/HANDOFF.md`, `docs/SESSION_PROTOCOL.md`, `docs/MAINNET_READINESS_FLOW.md` and `docs/AGENT_CHAIN_OF_AUTHORITY.md` now say so. `docs/HANDOFF_LOG.md` and older architecture notes are history and were left as written.
- CI is non-blocking: independent, isolated work continues while it runs; CI must pass on the final head, reviews must be complete and browser verification done before a merge.
- `.claude/skills/frontier-director/wait-for-op.mjs`: one active waiter per operation. Each waiter claims a numbered ticket with mkdir; tickets are never deleted, so claim order equals number order. The lowest live ticket owns. A ticket judged dead, expired or released gets a permanent tombstone (a reused PID cannot revive it). A ticket still being written makes the next waiter wait, not guess. The owner re-checks on every poll and before reporting, standing down 30 s before its maximum age (`OWNERSHIP_LOST`, exit 6). Keys hash the exact op and id. Values may start with `--`. Nothing signals or kills any process (`process.kill(pid, 0)` is an existence check).
- `/pr-gate` step 2 stops only for a duplicate or an unapproved third PR; gating an open PR while two are open is normal, and independent work continues locally on its own branch.
- Baton: #312 result and Phase 6B (Commander Genesis) as the next unit.

## Evidence
- `node .claude/skills/frontier-director/wait-for-op.mjs --self-test`: 22/22. Deterministic cases (injected time and liveness): simultaneous claims, crash, pause past expiry and the expired owner not resuming, expiry margin, reused PID, restart after release, ambiguous unwritten ticket before and after its grace period, key stability and collisions, argument parsing. Real processes: eight waiters started at once, three rounds, and once with a crashed owner present: one reports each time.
- An earlier design (single lock file plus a takeover guard) was used for the #312 waits; independent review found race windows in it, and it was replaced by this one.

## Not changed
- `AGENTS.md` and `CODEX.md` are untracked files owned by other agents; not edited.
