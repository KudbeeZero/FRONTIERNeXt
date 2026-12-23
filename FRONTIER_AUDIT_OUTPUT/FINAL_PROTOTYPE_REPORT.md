# FRONTIER Gameplay Systems — Prototype Suite & Final Report

**Branch:** `fix/duplicate-asa-plot-mint` @ `06483dd` (read-only audit)
**Output:** `FRONTIER_AUDIT_OUTPUT/` (all deliverables)
**Prototypes:** `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/` (6 standalone HTML files + 1 MCP design doc)

---

## PLAY — What You Can Interact With

Open any file in `FRONTIER_AUDIT_OUTPUT/PROTOTYPES/` directly in a browser. All are offline, browser-only, no app runtime, no on-chain calls, no real funds.

| Prototype | File | What It Does |
|-----------|------|--------------|
| **Developer Studio** (dashboard) | `FRONTIER_DEVELOPER_STUDIO.html` | Unified launcher linking all prototypes + MCP tool catalog |
| **Combat Lab** | `FRONTIER_COMBAT_LAB.html` | Battle simulator: current vs proposed engine modes, mulberry32 deterministic trials (100/1000/10000), power breakdowns, victory probability, canvas charts |
| **Genesis Lab** | `FRONTIER_GENESIS_LAB.html` | Commander DNA lab: 12 bloodlines, diploid genome (dominant/recessive), rare mutations, inheritance simulation, evolution tree (levels 1-100, prestige) |
| **War Room** | `FRONTIER_WAR_ROOM.html` | Nine-phase battle theater (Recon → Aftermath), morale decay, pillage, commander abilities, Monte Carlo victory simulator with round histogram |
| **Territory Lab** | `FRONTIER_TERRITORY_LAB.html` | 25-subplot territory map: biome yields (Plains/Mountain/Forest/Desert/Tundra/Volcanic), storage caps, cooldowns, AI Lab reduction, yield projection |
| **Economy Lab** | `FRONTIER_ECONOMY_LAB.html` | Offline ASCEND token economy: 100-100k players over 30-365 days, faucets/sinks, treasury health, Gini, supply & flow charts |
| **MCP Architecture** | `MCP_ARCHITECTURE.md` | Read-only MCP server design: stdio/SSE/Streamable HTTP, tool catalog, security model, TypeScript implementation sketch |

**How to start:** Open `FRONTIER_DEVELOPER_STUDIO.html` → click any prototype → opens in new tab.

---

## SEE — What Was Built

### 6 Standalone HTML Prototypes

Each is a single self-contained HTML file (CSS + JS embedded), no build step, no dependencies.

1. **FRONTIER_COMBAT_LAB.html** (41 KB) — Combat engine comparison. Models power = troops×10 + iron×0.5 + fuel×0.8 + crystal×1.2, with commander multipliers and biome modifiers. Deterministic simulation plus random ±10% commander ability swings. Victory probability charted across trial counts.

2. **FRONTIER_GENESIS_LAB.html** (42 KB) — Commander genome system. 12 founding bloodlines with animal totems. Each Commander carries a diploid genome (5 traits, dominant/recessive alleles). Mutations roll at 5% per gene. Progression: XP = level² × 100, +0.5 attack/+0.3 defense per level, prestige resets to level 1 with +5% per tier (max 3). Inheritance: paternal bloodline, 50/50 allele draw, mutation suppression for same-bloodline pairings.

3. **FRONTIER_WAR_ROOM.html** (34 KB) — Nine engagement phases rendered as active/done/pending cards. Live battlefield HP bars, morale tracker, pillage estimator, result panel. Monte Carlo tab runs 100/1000/10000 trials and draws a round-distribution histogram on canvas.

4. **FRONTIER_TERRITORY_LAB.html** (31 KB) — 25-plot grid map. Each plot has biome, level, yields (iron/fuel/crystal/rare), cooldown, stored resources. Status: idle/extracting/cooldown/full. Full plots stop extracting (no stuck "EXTRACTING…"). Projection tab models N hours with AI Lab cooldown reduction and storage overflow handling.

5. **FRONTIER_ECONOMY_LAB.html** (30 KB) — Token economy simulation. Whale/non-whale player balances, daily mint (faucet) and burn/fee (sink), churn and new players. Metrics: final supply, daily inflation, treasury balance, health score (0-100), Gini coefficient, broke/whale counts. Canvas supply-over-time and mint-vs-burn charts.

6. **FRONTIER_DEVELOPER_STUDIO.html** (21 KB) — Unified dashboard. Card grid launching each prototype. MCP tool catalog table (10 tools, 3 resources, 1 prompt). Quick-action buttons to open any file in a new tab.

### 1 Design Document

**MCP_ARCHITECTURE.md** (8.6 KB) — Read-only MCP server design:
- Transport: stdio (local), SSE, Streamable HTTP
- 10 tools across Combat/Territory/Economy/Commander/NFT/Chain domains (all read-only)
- 3 resources, 1 prompt template
- Security: no secrets, read-only adapters, rate limiting, Zod validation, LocalNet-only chain
- TypeScript folder/implementation sketch

---

## RELIABILITY — Limitations & Caveats

### Offline-Only by Design
- All prototypes run entirely in the browser. They do not connect to the FRONTIER app, its Postgres database, or any Algorand network.
- No real money, no mainnet, no paid services, no production data. Parameters are illustrative, not authoritative.

### Not Verified Against Live Code
- Combat formulas mirror `server/engine/battle/tuning.ts` and `resolve.ts` but are re-implemented independently in the prototypes. They are **approximations**, not exact replicas.
- Territory model reflects known fixes (full plot no longer starts cooldown; AI Lab reduction applies) from the audit notes, but is not connected to `server/storage/db.ts`.
- Economy simulation is a standalone agent-based model; it does not read actual FRONTIER transaction or balance data.

### Browser Compatibility
- Tested structure only (single HTML files). Canvas drawing uses standard 2D API. No framework dependencies. Should work in any modern browser (Chrome, Firefox, Safari, Edge).
- No responsive breakpoints beyond simple grid stacking; designed for desktop-first viewing.

### Recommended Next Steps (Owner)
1. Open `FRONTIER_DEVELOPER_STUDIO.html` and review each prototype.
2. Compare Combat Lab results against `FRONTIER_AUDIT_OUTPUT/FRONTIER_COMBAT_MODIFIERS.csv` for formula alignment.
3. If pursuing MCP implementation, use `MCP_ARCHITECTURE.md` as the spec; start with stdio transport and `combat.simulate` / `economy.simulate` tools.
4. Prototype files are in `FRONTIER_AUDIT_OUTPUT/` (untracked, not to be committed per AGENTS.md housekeeping rules).

---

## Summary of All Deliverables in `FRONTIER_AUDIT_OUTPUT/`

**Audit reports:**
- `FRONTIER_MASTER_ARCHITECTURE_API_AUDIT.md` — 13-section architecture audit
- `FRONTIER_API_INVENTORY.csv` — 50+ endpoints
- `FRONTIER_MIDDLEWARE_INVENTORY.csv` — 15 middleware stages, 11 workers
- `FRONTIER_OPEN_SOURCE_EVALUATION.csv` — 16 packages, license/risk
- `FRONTIER_INDEPENDENT_CODE_REVIEW.md` — 20 improvements with file:line refs
- `FRONTIER_GAMEPLAY_INTEGRITY_MATRIX.csv` — 20 findings
- `FRONTIER_RESOURCE_CALCULATIONS.csv` — resource/token mapping
- `FRONTIER_COMBAT_MODIFIERS.csv` — combat modifier matrix
- `FRONTIER_COMMANDER_INTEGRATION.md` — Commander/Gensis assessment
- `FRONTIER_VISUAL_IMPROVEMENTS.md` — 10 visual improvements
- `FRONTIER_OWNER_FINAL_REPORT.md` — 1-10 scores across 12 categories

**Prototypes (this session):**
- `PROTOTYPES/FRONTIER_DEVELOPER_STUDIO.html`
- `PROTOTYPES/FRONTIER_COMBAT_LAB.html`
- `PROTOTYPES/FRONTIER_GENESIS_LAB.html`
- `PROTOTYPES/FRONTIER_WAR_ROOM.html`
- `PROTOTYPES/FRONTIER_TERRITORY_LAB.html`
- `PROTOTYPES/FRONTIER_ECONOMY_LAB.html`
- `MCP_ARCHITECTURE.md`

All prototype files are untracked and not committed, per AGENTS.md constraints. No application source was modified. No commits, pushes, or deploys were performed.