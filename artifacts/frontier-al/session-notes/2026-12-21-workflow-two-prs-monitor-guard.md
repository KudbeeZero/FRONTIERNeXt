# 2026-12-21 — Workflow: two open PRs, non-blocking CI, one enforced monitor per operation

Owner directive (2026-12-21), persisted in the live instruction files.

## Changes
- Two open PRs at most (drafts and #302 count; a third needs owner approval). The older "one open PR at a time" lines in `ship`, `closeout`, `end-session`, `handoff-audit`, `pr-gate`, `CLAUDE.md`, `docs/HANDOFF.md`, `docs/SESSION_PROTOCOL.md`, `docs/MAINNET_READINESS_FLOW.md` and `docs/AGENT_CHAIN_OF_AUTHORITY.md` now say so. `docs/HANDOFF_LOG.md` and older architecture notes are history and were left as written.
- CI is non-blocking: independent, isolated work continues while it runs; CI must pass on the final head, reviews must be complete and browser verification done before a merge.
- The monitor helper (`wait-for-op.mjs`) was split out of this PR on the owner's decision (2026-12-22) after ten review rounds kept finding new edge cases in it; it continues in its own later PR. This PR keeps the single-monitor rule as written policy.
- `/ship`, `CLAUDE.md` and `SESSION_PROTOCOL.md` no longer allow a merge on local green when CI cannot be read: no merge, note "CI unverified", keep working. The two-PR rule now says "drafts count; see docs/PR_RULES.md" rather than naming a PR.
- `/pr-gate` step 2 stops only for a duplicate or an unapproved third PR; gating an open PR while two are open is normal, and independent work continues locally on its own branch.
- Baton: the #312 result (the Phase 6B direction is recorded with its own unit, not here).

## Evidence
- An earlier design (single lock file plus a takeover guard) was used for the #312 waits; independent review found race windows in it, and it was replaced by this one.

## Not changed
- `AGENTS.md` and `CODEX.md` are untracked files owned by other agents; not edited.
