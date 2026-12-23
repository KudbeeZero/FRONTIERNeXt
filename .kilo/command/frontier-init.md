---
description: Initialize Frontier skills + MCP server for Kilo Code sessions
agent: code
---

# Frontier Initialization

Activates the FRONTIERNeXt skill set and MCP server for the current Kilo Code session.

## What this does

1. **Confirms MCP server** — `.kilo/mcp/server.js` is configured in `.kilo/kilo.jsonc`
2. **Lists discovered skills** — 10 Frontier skills + 3 existing project skills
3. **Shows configuration locations** — All config file paths
4. **Verifies MCP connectivity** — Runs a quick tools/list check

## Prerequisites

- Node.js installed (v22+)
- `node` available in PATH
- No application source changes required
- No worktrees created
- No interference with Claude or Codex

## Usage

```
/frontier-init
```

Or to verify MCP connectivity specifically:

```
/frontier-init --verify
```

## Configuration Files

| File | Purpose |
|------|---------|
| `.kilo/kilo.jsonc` | Project Kilo config (MCP server, skills paths, permissions) |
| `.kilo/mcp/server.js` | Frontier MCP server (10 read-only tools) |
| `.kilo/skills/*/SKILL.md` | 10 Frontier-specific skills |
| `artifacts/frontier-al/.agents/skills/*/SKILL.md` | 3 existing project skills (ui-ux-pro-max, agent-tools, audit-website) |
| `AGENTS.md` | Repo rules and current state (baton) |
| `CLAUDE.md` | Session relay protocol + codebase reference |

## MCP Tools (10)

| Tool | Domain | Read-Only |
|------|--------|-----------|
| combat.simulate | Combat | ✅ |
| combat.montecarlo | Combat | ✅ |
| territory.listPlots | Territory | ✅ |
| territory.projectYield | Territory | ✅ |
| economy.simulate | Economy | ✅ |
| economy.healthScore | Economy | ✅ |
| commander.profile | Commander | ✅ |
| commander.inherit | Commander | ✅ |
| nft.lookup | NFT/Chain | ✅ |
| chain.localnetStatus | Chain | ✅ |

## Frontier Skills (10)

| Skill | Domain |
|-------|--------|
| frontier-architecture | Repo layout, system boundaries |
| commander-genesis | DNA, progression, archetypes, ASA |
| cinematic-globe | WebGL, camera levels, perspectives |
| combat-economy | Battle math, tuning, ASCEND economy |
| algorand-asa | Commander NFT, ASCEND token, ARC-3 |
| database-integrity | Schema, migrations, integrity patterns |
| browser-testing | Headless visual testing, CDP validation |
| code-review | Audit methodology, P1/P2/P3 classification |
| low-memory | Memory targets, optimization guidelines |
| single-monitor | Session discipline, multi-agent coordination |

## Existing Project Skills (3)

| Skill | Location |
|-------|----------|
| ui-ux-pro-max | `artifacts/frontier-al/.agents/skills/ui-ux-pro-max/` |
| agent-tools | `artifacts/frontier-al/.agents/skills/agent-tools/` |
| audit-website | `artifacts/frontier-al/.agents/skills/audit-website/` |

## Golden Rules

**PLAY** — Working gameplay. **SEE** — Visual evidence. **RELIABILITY** — Verified correctness.

No new worktrees. No application source changes. No interference with Claude or Codex.
No secrets exposed. No paid services.
