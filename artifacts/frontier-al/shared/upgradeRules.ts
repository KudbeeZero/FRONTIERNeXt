/**
 * Plot upgrades (defense / yield / mine / bunker) — the single rule both storages
 * enforce and every menu displays.
 *
 * Before this module the server charged for upgrades that did nothing (defense at
 * the cap, richness already 100) and could even LOWER defense (min(10, d+1) when
 * turrets/fortress had lifted it above 10). Yield and bunker had no cap at all.
 *
 * Existing investments are never reduced: a value already above a cap is kept;
 * only further purchases are refused.
 */
import { UPGRADE_COSTS } from "./schema";

export const UPGRADE_LIMITS = {
  /** Upgrade-bought defense stops here (improvements may still lift defenseLevel higher). */
  defenseLevelMax: 10,
  /** Five yield upgrades: 1.0 → 2.0. Proposed cap — tune in one place. */
  yieldMultiplierMax: 2.0,
  yieldStep: 0.2,
  richnessMax: 100,
  richnessStep: 10,
  /** Default repair rate is 24/day; five bunker upgrades → 49/day. Proposed cap. */
  influenceRepairRateDefault: 24,
  influenceRepairRateMax: 49,
  influenceRepairStep: 5,
} as const;

export type PlotUpgradeType = "defense" | "yield" | "mine" | "bunker";

export interface PlotUpgradeFacts {
  defenseLevel: number;
  yieldMultiplier: number;
  richness: number;
  influenceRepairRate?: number | null;
}

export type PlotUpgradeCheck =
  | { ok: true; type: PlotUpgradeType; current: number; next: number; max: number; cost: { iron: number; fuel: number } }
  | {
      ok: false;
      code: "invalid" | "at_max" | "insufficient";
      reason: string;
      type?: PlotUpgradeType;
      current?: number;
      max?: number;
      cost?: { iron: number; fuel: number };
      shortfall?: { iron: number; fuel: number };
    };

const round2 = (v: number) => Math.round(v * 100) / 100;
const EPS = 1e-9;

/** Current value, value after one upgrade, and the cap, for one upgrade type. */
function ladder(facts: PlotUpgradeFacts, type: PlotUpgradeType): { current: number; next: number; max: number; label: string } {
  const L = UPGRADE_LIMITS;
  switch (type) {
    case "defense":
      return { current: facts.defenseLevel, next: facts.defenseLevel + 1, max: L.defenseLevelMax, label: "Defense level" };
    case "yield":
      return { current: round2(facts.yieldMultiplier), next: round2(facts.yieldMultiplier + L.yieldStep), max: L.yieldMultiplierMax, label: "Yield multiplier" };
    case "mine":
      return { current: facts.richness, next: Math.min(L.richnessMax, facts.richness + L.richnessStep), max: L.richnessMax, label: "Richness" };
    case "bunker": {
      const rate = facts.influenceRepairRate ?? L.influenceRepairRateDefault;
      return { current: rate, next: rate + L.influenceRepairStep, max: L.influenceRepairRateMax, label: "Influence repair rate" };
    }
  }
}

export function isPlotUpgradeType(type: string): type is PlotUpgradeType {
  return type === "defense" || type === "yield" || type === "mine" || type === "bunker";
}

/**
 * Decide whether a plot upgrade may be bought. `balance` omitted → affordability is not checked
 * (used by menus that only want the ladder). Order of reasons: invalid → at max → insufficient.
 */
export function checkPlotUpgrade(
  facts: PlotUpgradeFacts,
  type: string,
  balance?: { iron: number; fuel: number },
): PlotUpgradeCheck {
  const costRow = UPGRADE_COSTS[type];
  if (!isPlotUpgradeType(type) || !costRow) return { ok: false, code: "invalid", reason: "Invalid upgrade type" };
  const cost = { iron: costRow.iron, fuel: costRow.fuel };
  const { current, next, max, label } = ladder(facts, type);
  if (current >= max - EPS) {
    return { ok: false, code: "at_max", type, current, max, cost, reason: `${label} is already at its maximum (${max})` };
  }
  if (balance && (balance.iron < cost.iron || balance.fuel < cost.fuel)) {
    const shortfall = { iron: Math.max(0, cost.iron - balance.iron), fuel: Math.max(0, cost.fuel - balance.fuel) };
    return { ok: false, code: "insufficient", type, current, max, cost, shortfall, reason: "Insufficient resources" };
  }
  return { ok: true, type, current, next, max, cost };
}

/** The parcel fields one upgrade changes (only call after checkPlotUpgrade returned ok). */
export function applyPlotUpgrade(facts: PlotUpgradeFacts, type: PlotUpgradeType): Partial<PlotUpgradeFacts> {
  const { next } = ladder(facts, type);
  switch (type) {
    case "defense": return { defenseLevel: next };
    case "yield":   return { yieldMultiplier: next };
    case "mine":    return { richness: next };
    case "bunker":  return { influenceRepairRate: next };
  }
}
