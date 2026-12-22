# 2026-12-21 — Workflow: two open PRs, non-blocking CI, one enforced monitor per operation

Owner directive (2026-12-21), persisted in the live instruction files.

## Changes
- Two open PRs at most (drafts and #302 count; a third needs owner approval). The older "one open PR at a time" lines in `ship`, `closeout`, `end-session`, `handoff-audit`, `pr-gate`, `CLAUDE.md`, `docs/HANDOFF.md`, `docs/SESSION_PROTOCOL.md`, `docs/MAINNET_READINESS_FLOW.md` and `docs/AGENT_CHAIN_OF_AUTHORITY.md` now say so. `docs/HANDOFF_LOG.md` and older architecture notes are history and were left as written.
- CI is non-blocking: independent, isolated work continues while it runs; CI must pass on the final head, reviews must be complete and browser verification done before a merge.
- `.claude/skills/frontier-director/wait-for-op.mjs`: one waiter per operation, enforced. A second waiter exits `DUPLICATE` (3). Atomic lock (temp file plus hard link); a stale lock is replaced only under a takeover guard that re-reads it; a leftover guard is reclaimed only from a dead holder and released only by its owner; locks expire at their maximum age; the sentinel is matched against the last five lines only; arguments validated; parent exit prints `PARENT_EXITED` (130); unexpected errors print `WAITER_ERROR` (5).
- Baton: #312 result and Phase 6B (Commander Genesis) as the next unit.

## Evidence
- `node .claude/skills/frontier-director/wait-for-op.mjs --self-test`: 12/12, including six waiters started at once against a free key and against a stale lock (one wins each). The stale-lock race depends on timing; its failure on earlier code was not reproduced.
- Used as the waiter for every build, browser run and CI run while #312 was finished.

## Not changed
- `AGENTS.md` and `CODEX.md` are untracked files owned by other agents; not edited.
