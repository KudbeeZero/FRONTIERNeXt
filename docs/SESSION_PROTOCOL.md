# Session Relay Protocol

> The container is ephemeral. Treat every chat as **one reviewed PR**, and make
> the handoff between chats an **audited artifact, not trust**.

This repo is worked on across many short-lived chat sessions in disposable
containers. Nothing about a chat survives except what it commits and pushes.
The Session Relay Protocol turns that constraint into a discipline: each chat is
a single, mergeable, independently-audited unit of work, and the only thing
passed between chats is a small, verifiable **baton**.

The old flow ran the loop across two chats: chat N audited chat N-1's PR, then
chat N+1 merged it — a full chat of latency and an independent subagent re-running
the suite on someone else's work. **That latency is now removed:** one agent runs
the entire loop in a single continuous `/ship` run, self-auditing its own diff
before opening the PR. No inter-chat wait, no separate auditor for the normal
case.

---

## Team-aware execution

Claude 1 is the lead and sole merger. The loop below is the lead's end-to-end integration loop. Claude 2 and Kilo may run distinct scoped work packages in their own existing clones and contributor branches for the same lead-owned PR; they stop at a committed handoff with immutable SHAs and focused verification evidence. See [AGENT_TEAM_OPERATING_MODEL.md](./AGENT_TEAM_OPERATING_MODEL.md). The current local-first and financial merge gates, PR limits and lead-only merge rule in [PR_RULES.md](./PR_RULES.md) supersede the historical CI language below. Never switch another agent's checkout, kill shared services, or create a new worktree.

## The single-agent end-to-end loop (`/ship`)

```
   START ──▶ read concise baton (docs/HANDOFF.md)
            │   extract unit + target branch
            ▼
         git fetch + branch off clean origin/main
            ▼
         implement ONE unit (failing-first test for behavior changes)
            ▼
         self-verify (no subagent): install --frozen-lockfile · check · test:server · test
            ▼
         self-audit own diff (step 5): cite file:line evidence for every claim,
            scope-creep / untested / security / NOT-verified; write docs/audits/<branch>.md
            ▼
         open EXACTLY ONE PR into main  (## Audit checklist in body)
            ▼
         confirm green (gh pr checks; if unreadable: no merge, note it, keep working)
            ▼
         gh pr merge --squash --delete-branch  ·  fetch + checkout main + pull
            ▼
   END ───▶ rewrite concise baton (Current -> NEXT) · push (no [skip ci]) · session note
```

The full procedure lives in [`.claude/skills/ship/SKILL.md`](../.claude/skills/ship/SKILL.md).

### The baton is split
- **`docs/HANDOFF.md`** is now a **concise baton (≤80 lines):** Current unit ·
  NEXT (proposed branch, one-line scope, open risks, off-limits) · Last result ·
  tightened Definition of done · HARD RULES / off-limits. Read this, then run
  `/ship`. No full-history re-read every session.
- **`docs/HANDOFF_LOG.md`** holds the **full append-only history** (the prior
  661-line log moved here). Link from `HANDOFF.md`.

### Audit discipline preserved
Instead of an independent subagent auditing the *previous* chat's PR, the same
agent that did the work **audits its own diff before opening the PR** (step 5 of
`/ship`), citing `file:line` evidence for every claim. The independent-auditor
path is reserved for the **funds/ASA/auth (HARD RULES) lane**, gated behind
`USE_INDEPENDENT_AUDITOR=1` — a funds-lane unit missing the flag is a hard
blocker, not a skip (see `/ship` step 12). Audit file format is unchanged
(`docs/audits/README.md`).

---

## Invariants

1. **At most two open PRs** (drafts count; a third needs owner approval; see docs/PR_RULES.md). CI is non-blocking:
   independent work continues while it runs, and a PR merges only when CI passes on its final head
   (and, for funds/ASA/auth, after the second audit).
2. **The baton is the single source of truth** for "what's next." If it isn't in
   the baton, it isn't the plan.
3. **Nothing lands on `main` unreviewed.** Normal units merge only after CI is green
   on the final head + a completed self-audit (local green alone never merges). Funds/ASA/auth
   units additionally require the independent second pass recorded in `docs/audits/`, the owner's
   approval of the merge, and a manual CI run. `/mainnet-gate` PASS + `algo-auditor` PASS are required
   before any MainNet enablement (docs/PR_RULES.md §6).
4. **Never over-claim.** A result is "validated" only if a test backs it. Say
   "untested" when it is untested. "CI is green" and "the fix works" are separate
   claims — verify both, pin the exact head SHA.
5. **Local == GitHub.** `git status` clean and `git log origin/<branch>..HEAD`
   empty before stopping. The container is ephemeral; unpushed work is lost work.

---

## Artifacts

| Artifact | Path | Purpose |
|----------|------|---------|
| Baton (concise) | `docs/HANDOFF.md` | Current unit + NEXT + Last result + DoD + HARD RULES. ≤80 lines. |
| History (log) | `docs/HANDOFF_LOG.md` | Full append-only prior history. |
| Audit reports | `docs/audits/<branch>.md` | One audit per PR (self-audit by default; independent for funds/ASA/auth). |
| Ship skill | `.claude/skills/ship/SKILL.md` | The single end-to-end orchestrator (entry point). |
| Legacy audit skill | `.claude/skills/handoff-audit/SKILL.md` | Manual/exception path + independent-auditor checklist. |
| Close skill | `.claude/skills/closeout/SKILL.md` | The close phase `/ship` invokes (steps 9-11); no user prompts. |
| End-session skill | `.claude/skills/end-session/SKILL.md` | Verifies the safe-stop guarantee; what `/ship` does at exit. |
| CI | `.github/workflows/ci.yml` | Typecheck + full vitest suite on push + PR. |

---

## CI is the definition of "green"

The audit's "green" must mean the same thing as CI's "green." CI runs, and
`/ship` re-runs locally, exactly:

```bash
pnpm install --frozen-lockfile
pnpm --filter @workspace/frontier-al run check        # tsc typecheck
pnpm --filter @workspace/frontier-al run test:server  # vitest server suite
pnpm --filter @workspace/frontier-al run test         # vitest client suite
```

If `gh pr checks` is unavailable, `/ship` does not merge: it leaves the PR open with
"CI unverified" noted in the PR description, keeps everything pushed, and continues
other isolated work until the head's checks can be read and are green. Local green never stands in for a verified CI pass. Pin the exact head-commit SHA when claiming green.
