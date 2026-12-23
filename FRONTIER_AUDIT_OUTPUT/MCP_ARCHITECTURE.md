# FRONTIER MCP Server Architecture

**Status:** Design document (prototype, offline)
**Scope:** Standalone Model Context Protocol (MCP) server exposing FRONTIER game systems to AI agents and external tooling.
**Constraints:** Read-only for app source. No on-chain calls. No real funds. No production database access. LocalNet only for any blockchain interaction.

---

## 1. Overview

The MCP server acts as a bridge between LLM agents / AI tooling and the FRONTIER game backend. It exposes game state, combat simulation, territory management, economy modeling, and Commander/Genesis data as MCP tools and resources.

Architecture follows a layered design:

```
┌─────────────────────────────────────────────────────────┐
│                   MCP Client (LLM / Tool)               │
└─────────────────────┬───────────────────────────────────┘
                      │ stdio / SSE / Streamable HTTP
┌─────────────────────▼───────────────────────────────────┐
│                    MCP Protocol Layer                   │
│  (tools, resources, prompts, sampling, roots, logging) │
└─────────────────────┬───────────────────────────────────┘
                      │ JSON-RPC
┌─────────────────────▼───────────────────────────────────┐
│                  MCP Server (TypeScript/Node)           │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────────┐   │
│  │ Tools Router│ │ Resource Svr│ │ Prompt Manager  │   │
│  └─────────────┘ └─────────────┘ └─────────────────┘   │
└─────────────────────┬───────────────────────────────────┘
                      │ internal API (read-only adapters)
┌─────────────────────▼───────────────────────────────────┐
│              Game Domain Adapters (read-only)           │
│  Combat • Territory • Economy • Commander • NFT        │
└─────────────────────┬───────────────────────────────────┘
                      │ read-only queries / stubs
┌─────────────────────▼───────────────────────────────────┐
│             FRONTIER App (Express + Postgres)           │
│   (existing server, not modified by this prototype)     │
└─────────────────────────────────────────────────────────┘
```

---

## 2. Transport Options

| Transport | Use Case | Pros | Cons |
|-----------|----------|------|------|
| **stdio** | Local CLI agents, desktop tools | Simple, no network, easy to sandbox | Local only |
| **SSE** | Browser-based dashboards | Works over HTTP, familiar | Connection management |
| **Streamable HTTP** | Production, remote agents | Single endpoint, resumable, scalable | More complex |

**Recommendation:** Start with `stdio` for local development (Developer Studio), add Streamable HTTP for remote access later.

---

## 3. Capability Surface

### 3.1 Tools (executable actions / queries)

| Tool | Description | Read/Write | Domain |
|------|-------------|------------|--------|
| `combat.simulate` | Run a deterministic battle between two forces | Read | Combat |
| `combat.montecarlo` | Victory probability over N trials | Read | Combat |
| `territory.listPlots` | List all subplots with status & yields | Read | Territory |
| `territory.projectYield` | Project resource yield over N hours | Read | Territory |
| `economy.simulate` | Run ASCEND token economy simulation | Read | Economy |
| `economy.healthScore` | Compute treasury health score | Read | Economy |
| `commander.profile` | Get Commander genome, stats, level | Read | Commander |
| `commander.inherit` | Simulate inheritance between two Commanders | Read | Commander |
| `nft.lookup` | Look up NFT mint status and delivery state | Read | NFT |
| `chain.localnetStatus` | LocalNet node / ASA / transfer queue status | Read | Chain (LocalNet only) |

All tools are **read-only**. No tool mutates app state, sends transactions, or writes to production databases.

### 3.2 Resources (exposed data)

| Resource URI | Description |
|--------------|-------------|
| `frontier://combat/tuning` | Combat tuning constants |
| `frontier://territory/plots` | Current subplot states |
| `frontier://economy/params` | Economy simulation parameters |
| `frontier://commander/genome` | Commander genome schema |
| `frontier://nft/queue` | Transfer queue state (LocalNet) |

### 3.3 Prompts (templated agent instructions)

| Prompt | Description |
|--------|-------------|
| `frontier://prompts/battle-analysis` | Analyze a battle result and suggest adjustments |
| `frontier://prompts/territory-optimization` | Optimize subplot allocation for yield |
| `frontier://prompts/economy-tuning` | Tune economy parameters for target health |

---

## 4. Security Model

- **No secrets in tools.** API keys, mnemonics, and private keys never appear in tool schemas or responses.
- **LocalNet only.** Any chain interaction is restricted to LocalNet. MainNet/TestNet access is refused at the adapter layer.
- **Read-only adapters.** The MCP server never calls mutating app routes (no `POST /transfer`, no `POST /mint`).
- **Rate limiting.** Per-client call limits on expensive tools (montecarlo, economy.simulate).
- **Input validation.** Zod schemas on every tool input; bounds on trials, days, player counts to prevent DoS.

---

## 5. Implementation Sketch (TypeScript)

```
server/
  index.ts              -- MCP server entry (stdio + HTTP)
  transport/            -- stdio, SSE, streamable-HTTP adapters
  tools/
    combat.ts           -- combat.simulate, combat.montecarlo
    territory.ts        -- territory.listPlots, territory.projectYield
    economy.ts          -- economy.simulate, economy.healthScore
    commander.ts        -- commander.profile, commander.inherit
    nft.ts              -- nft.lookup
    chain.ts            -- chain.localnetStatus (LocalNet only)
  adapters/
    combatAdapter.ts    -- wraps existing resolve.ts (read-only)
    territoryAdapter.ts -- wraps mineResources/collectAll (read-only)
    economyAdapter.ts   -- standalone simulation (no app dependency)
    commanderAdapter.ts -- wraps Genesis genome model
  schemas/
    zod schemas for every tool input/output
  middleware/
    rateLimit.ts
    auth.ts             -- optional bearer token for HTTP transport
    audit.ts            -- log all tool calls (no secrets)
```

---

## 6. Example Tool: `combat.simulate`

**Input:**
```json
{
  "attacker": {"power": 200, "commander": "sentinel"},
  "defender": {"power": 180, "commander": "reaper"},
  "biome": "plains",
  "rounds": 9
}
```

**Output:**
```json
{
  "winner": "attacker",
  "rounds": 5,
  "attackerHp": 12,
  "defenderHp": 0,
  "phases": ["Recon","Deployment","Opening Volley","Maneuver","Melee"],
  "pillage": 45,
  "log": [...]
}
```

---

## 7. Integration with Developer Studio

The `FRONTIER_DEVELOPER_STUDIO.html` prototype embeds lightweight MCP-style calls directly in the browser (no server). When a real MCP server is available, the studio can switch from embedded simulation to remote tool calls via `stdio` or Streamable HTTP.

---

## 8. Out of Scope (for this prototype)

- No on-chain transaction signing or submission.
- No MainNet/TestNet configuration.
- No production database writes.
- No authentication beyond optional bearer token.
- No persistent resource storage beyond in-memory simulation.

---