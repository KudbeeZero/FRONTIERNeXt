/** `/battle-planner?battle=<id>`: a refresh or a link returns to the same battle. */
export const battleAddress = (battleId: string | null) => (battleId ? `/battle-planner?battle=${encodeURIComponent(battleId)}` : "/battle-planner");
export const battleFromSearch = (search: string) => new URLSearchParams(search).get("battle") || null;
