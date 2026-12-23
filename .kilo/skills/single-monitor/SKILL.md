---
name: single-monitor
description: "FRONTIER single-monitor development discipline: one focused task per session, no context switching between monitors, preserve other agents' work (Claude, Codex), no duplicate monitors, no interference with parallel development, read-only verification before writing, session close-out with PLAY/SEE/RELIABILITY report, AGENTS.md baton as single source of truth, no committing to main, no worktrees without explicit request. Use for workflow discipline, session management, and multi-agent coordination questions."
---

# Single-Monitor Development Discipline

## Core Principle

**One monitor. One task. One session at a time.**

No context switching between monitors. No duplicate development streams. Preserve other agents' work and coordinate through shared artifacts.

## Session Rules

| Rule | Description |
|------|-------------|
| One unit per session | One scoped unit of work per chat/session |
| No main commits | Never commit directly to `main` |
| No worktrees | No new worktrees without explicit request |
| Preserve others' work | Don't overwrite Claude's or Codex's uncommitted changes |
| Read-only verification | Inspect before writing; verify git status before committing |
| Named paths only | `git add` specific files, never `-A` |
| No secrets | Never print or commit `.env`, mnemonics, tokens |

## Multi-Agent Coordination

### AGENTS.md (Baton)
- Single source of truth for current state
- Documents PR #298 status, CI results, open work
- Updated 2026-12-20, branch `feat/living-territory`

### Preservation List (Do Not Commit)
- `docs/SUBPLOTS_AND_TERRAFORMING_AUDIT.md`
- `docs/subplot-audit/`
- `.kilo/`, `.vscode/`
- `FRONTIER_MASTER_INTELLIGENCE_REPORT.md`
- `*-before-after.png`
- `AGENTS.md`, `CODEX.md`, session notes

## Session Close-Out (PLAY/SEE/RELIABILITY)

Every session must report:

```
Summary: <what changed — and does it actually work, test-backed or not?>
Next:    <next unit / branch>
PLAY:    <what the owner can play now, and the shortest route — or pending>
SEE:     <visual evidence with file paths — or pending>
RELIABILITY: <what measurably changed, with test counts — or pending>
```

Mark categories without deliverables as **pending**.

## Git Discipline

Before committing:
1. `git fetch` and `git status` immediately
2. Check for mid-task commits from other agents
3. `git add` named paths only, never `-A`
4. Verify local matches origin before pushing

## Port Discipline

- Port 5000: Frontier game server (Claude owns it — do not change)
- Port 5050: Proxy server (may be stopped/started as needed)
- Port 9222: Chrome remote debugging (for CDP validation)
- Port 3000: Vite client dev server

## Files

- `AGENTS.md` — Repo rules and current state (baton)
- `CLAUDE.md` — Session relay protocol + codebase reference
- `artifacts/frontier-al/CLAUDE.md` — App-level agent context + token efficiency
- `CODEX.md` — Codex pointer to AGENTS.md
- `.kilo/kilo.jsonc` — Kilo project configuration