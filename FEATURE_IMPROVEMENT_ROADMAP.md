# FEATURE IMPROVEMENT ROADMAP — FRONTIER

Ranked by player impact (high→low) then implementation effort (low→high). Based on code review, DB state, roadmap/handoff, and skill audits.

## Tier 1 — High impact, low effort (do first)
1. **Returning-player briefing** — add `/api/game/returning-summary` + panel showing "while you were away" (resources earned, attacks, territory changes). Evidence: `territory_players.last_seen_at` exists but unused. Effort: S.
2. **One-tap collect** — promote `/api/actions/collect` to a persistent top-bar button with cooldown. Evidence: TopBar.tsx, cooldown visible. Effort: S.
3. **Faction member counts** — show population in faction panel; seed starter factions. Effort: S.
4. **Defensive surface on mobile** — expose deploy-defense/drone in MobilePlotSheet. Effort: S.
5. **Loot box opening flow** — clarify open-loot-box result UI. Effort: S.

## Tier 2 — High impact, medium effort
6. **Free-player competitiveness** — rebalance AI aggression (NEXUS-7/SPECTRE) or add protection windows for new players. Evidence: 80 wins vs 0 for free players. Effort: M.
7. **Weapon NFT delivery UI** — add opt-in + delivery endpoints/UI for weapons (mirrors plot delivery). Effort: M.
8. **Civilization history view** — surface game_events/orbital_events as a player-facing timeline. Effort: M.
9. **Dynamic objectives** — richer ObjectiveHud generation from game state. Effort: M.
10. **Mobile navigation polish** — reduce panel overlap, ensure main action reachability (390×844). Effort: M.

## Tier 3 — Medium impact, medium/high effort
11. **Commander persistent memory** — store battle narrative memory per commander. Effort: M.
12. **Officer knowledge vaults** — Obsidian-style relationship graph for plots/officers. Effort: L.
13. **Cinematic planetary storytelling** — battle replay + orbital events → narrative loop. Effort: L.
14. **Personalized intelligence** — TacticalTerminal/CommTerminal personalized by player history. Effort: M.
15. **Returning-player notifications** — push/in-app notification centre. Effort: M.

## Tier 4 — Polish / performance
16. **Globe mobile zoom** — verify low-end performance; gate detail by distance. Effort: M.
17. **Battle recovery** — in-flight shots survive restart; replay integrity. Effort: H.
18. **Leaderboard identity** — show player names, not just faction. Effort: S.
19. **Construction one-tap** — quick-build from mobile sheet. Effort: S.
20. **Loot distribution verification** — playtest rare mineral/loot rates. Effort: M.

## Dependencies
- Tier 1 items are independent and can ship as small PRs.
- Tier 2 item 6 (balance) needs owner decision on AI aggression / protection windows.
- Tier 3 items 11–12 need new schema (Commander memory, knowledge graph) — migration required.
- All follow PR_RULES (at most 2 open PRs, no mainnet funds without gates).
