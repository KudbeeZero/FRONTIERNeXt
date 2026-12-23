/** One sentence for what a base collection paid: resources first, then any rare drops. */
export interface CollectRewards {
  minerals?: Record<string, number>;
  lootBoxes?: number;
}

const MINERAL_NAMES: Record<string, string> = {
  xenorite: "Xenorite", void_shard: "Void Shard", plasma_core: "Plasma Core", dark_matter: "Dark Matter",
};

export function collectSummary(moved: Record<string, number>, rewards?: CollectRewards): { title: string; description?: string } {
  const got = Object.entries(moved).filter(([, n]) => n > 0).map(([r, n]) => `${n} ${r}`);
  const rare = Object.entries(rewards?.minerals ?? {}).filter(([, n]) => n > 0).map(([m, n]) => `${n} ${MINERAL_NAMES[m] ?? m}`);
  const boxes = rewards?.lootBoxes ?? 0;
  if (boxes > 0) rare.push(`${boxes} loot box${boxes === 1 ? "" : "es"}`);
  const lines = [got.join(", "), rare.length ? `Rare find: ${rare.join(", ")}` : ""].filter(Boolean);
  return { title: got.length || rare.length ? "Collected" : "Nothing to collect yet", description: lines.join(" · ") || undefined };
}

/** Adds several collections together (Collect all), for one summary toast. */
export function mergeCollections(
  parts: { moved: Record<string, number>; rewards?: CollectRewards }[],
): { moved: Record<string, number>; rewards: CollectRewards } {
  const moved: Record<string, number> = {};
  const minerals: Record<string, number> = {};
  let lootBoxes = 0;
  for (const p of parts) {
    for (const [r, n] of Object.entries(p.moved)) moved[r] = (moved[r] ?? 0) + n;
    for (const [m, n] of Object.entries(p.rewards?.minerals ?? {})) minerals[m] = (minerals[m] ?? 0) + n;
    lootBoxes += p.rewards?.lootBoxes ?? 0;
  }
  for (const r of Object.keys(moved)) moved[r] = Math.round(moved[r]);
  return { moved, rewards: { minerals, lootBoxes } };
}
