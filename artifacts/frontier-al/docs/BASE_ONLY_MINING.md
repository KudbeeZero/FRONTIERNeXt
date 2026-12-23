# Base-only mining (humans) and what stays different for the AI

Owner decision, 2026-12-23: Base Management is the single place where a human player mines, collects and upgrades production. The per-plot **Mine** click is retired for humans.

## What changed for players
- No Mine / Extract / "Mine Resources" button, console command or cooldown on the Command Center, Inventory, Land Sheet or the globe plot card. They now say **Open base** (the console word `mine` still works as an alias for `base`).
- `POST /api/actions/mine` answers **410** (`MINING_MOVED_TO_BASE`) and touches nothing.
- Rare minerals and loot boxes drop from base collection (PR #326; see [BASE_MINING_REWARDS.md](./BASE_MINING_REWARDS.md)). This PR depends on #326 and #325 (plot yield in base rates), both merged.
- The "Mine Resources" TestNet mission now means: build a Mine, press Collect production. It auto-completes from the lifetime mined totals, which a base collection now increments.
- The old "Total Resources Extracted" tiles were removed from the Command Center and Inventory (they no longer describe a mechanic you can use).

## What is preserved
- **Stockpiles already sitting on plots** (`ironStored`, `fuelStored`, `crystalStored`) stay claimable once through "Collect stored plot resources" (`POST /api/actions/collect`). Nothing new fills them for humans.
- **Purchased plot upgrades keep their production value in the base:** richness and the plot yield multiplier feed the base rate (PR #325); other plot upgrades are unchanged.
- All balances, history and ownership are untouched; no migration.

## AI factions are not interrupted
The AI engine calls `storage.mineResources` directly (`server/storage/ai-engine.ts`, `mem.ts` autoplay). That path, its cooldown and its rare-drop rolls are unchanged.

### Remaining human vs AI production differences
| Aspect | Human | AI faction |
|---|---|---|
| Mining action | Base Mine (continuous, collect to bank) | Per-plot `mineResources` on the AI tick |
| Yield inputs | biome ore, richness, plot yield multiplier, power efficiency, Mine level | biome modifier, richness, influence, yield multiplier, satellite bonus (plot formula) |
| Rare drops | Base collection: 1 roll per 10 productive minutes (cap 6) | Plot mine roll as before |
| Influence and satellite bonus | do not apply to base rates (future parity item) | apply |
| Storage | Base capacity (HQ and Warehouse) | Plot storage capacity |

## Follow-ups (not in this PR)
- Unified production interface in Base Management (empire totals, time-to-full, Collect all bases).
- Commander advice from real production data; mission/tutorial copy beyond the TestNet mission.
- Audit that every paid production upgrade has a real effect on base output.
