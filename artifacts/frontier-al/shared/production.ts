/**
 * shared/production.ts
 *
 * One place that turns the server's territory views into the production picture a
 * player reads: per-hour output, uncollected stock, time until storage is full, why
 * a base is not producing, and rare-drop progress. Pure (no I/O); it only reads the
 * numbers the server already computed (`rates`, `capacity`, `power`, `base.stock`),
 * so every menu that shows production agrees with what a collection will move.
 */
import { REWARD_PROGRESS_CAP, REWARD_ROLL_MINUTES } from "./baseRewards";
import { TERRITORY_RESOURCES, type Stock, type TerritoryView } from "./territory";

export type ProductionStatus = "producing" | "partly_full" | "storage_full" | "underpowered" | "no_mine" | "no_hq";

export interface BaseProduction {
  parcelId: string;
  plotId: number;
  status: ProductionStatus;
  /** One sentence for the player; says what to do when production is interrupted. */
  statusText: string;
  perHour: Stock;
  stock: Stock;
  capacity: number;
  /** Minutes until the FIRST producing store is full (0 when one already is); null when nothing is produced. */
  minutesToFull: number | null;
  mineLevel: number;
  powerEfficiency: number;
  building: boolean;
  /** Rare-drop progress in rolls (whole plus fraction), and the cap. */
  rareRolls: number;
  rareRollsCap: number;
  /**
   * Minutes of productive Mine time until the next roll. Rolls accrue in real time while the Mine
   * has room (any power level above zero). Null when not productive now or the bank is at its cap.
   */
  minutesToNextRoll: number | null;
  collectable: boolean;
}

export interface ProductionSummary {
  bases: BaseProduction[];
  perHour: Stock;
  uncollected: Stock;
  /** Bases holding at least one whole unit to collect. */
  collectable: number;
}

const emptyStock = (): Stock => ({ iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 });

function statusOf(v: TerritoryView, producing: TerritoryResource[], mineLevel: number): [ProductionStatus, string] {
  if ((v.base.buildings.headquarters ?? 0) === 0) return ["no_hq", "Build a Headquarters first."];
  if (producing.length > 0 && producing.every((r) => v.base.stock[r] >= v.capacity)) {
    return ["storage_full", "Storage is full, so production has stopped. Collect, or add a Warehouse or Headquarters level."];
  }
  if (mineLevel === 0) return ["no_mine", "No Mine here: no iron or crystal, and no rare drops. Build a Mine."];
  if (v.power.demand > 0 && v.power.efficiency < 1) {
    return ["underpowered", `Underpowered (${Math.round(v.power.efficiency * 100)}%). Build a Power Plant or upgrade it.`];
  }
  const full = producing.filter((r) => v.base.stock[r] >= v.capacity);
  if (full.length > 0) return ["partly_full", `${full.map((r) => r[0].toUpperCase() + r.slice(1)).join(" and ")} storage is full and has stopped. Collect to keep it producing.`];
  return ["producing", "Producing."];
}

type TerritoryResource = (typeof TERRITORY_RESOURCES)[number];

export function summarizeProduction(territories: TerritoryView[]): ProductionSummary {
  const perHour = emptyStock();
  const uncollected = emptyStock();
  const bases: BaseProduction[] = territories.map((v) => {
    const producing = TERRITORY_RESOURCES.filter((r) => v.rates[r] > 0);
    const mineLevel = v.base.buildings.mine ?? 0;
    const ph = emptyStock();
    for (const r of TERRITORY_RESOURCES) {
      ph[r] = v.rates[r] * 60;
      perHour[r] += ph[r];
      uncollected[r] += v.base.stock[r];
    }
    let minutesToFull: number | null = null;
    if (producing.length > 0) {
      minutesToFull = Math.min(...producing.map((r) => Math.max(0, (v.capacity - v.base.stock[r]) / v.rates[r])));
    }
    const [status, statusText] = statusOf(v, producing, mineLevel);
    const ironOrCrystalRoom = (["iron", "crystal"] as const).some((r) => v.rates[r] > 0 && v.base.stock[r] < v.capacity);
    const rareRolls = v.base.rewardProgress ?? 0;
    const frac = rareRolls - Math.floor(rareRolls + 1e-9);
    return {
      parcelId: v.parcelId,
      plotId: v.plotId,
      status,
      statusText,
      perHour: ph,
      stock: { ...v.base.stock },
      capacity: v.capacity,
      minutesToFull,
      mineLevel,
      powerEfficiency: v.power.efficiency,
      building: v.base.construction != null,
      rareRolls,
      rareRollsCap: REWARD_PROGRESS_CAP,
      minutesToNextRoll: mineLevel > 0 && ironOrCrystalRoom && rareRolls < REWARD_PROGRESS_CAP - 1e-9 ? (1 - Math.max(0, frac)) * REWARD_ROLL_MINUTES : null,
      collectable: TERRITORY_RESOURCES.some((r) => v.base.stock[r] >= 1),
    };
  });
  return { bases, perHour, uncollected, collectable: bases.filter((b) => b.collectable).length };
}

// Re-exported so callers build their own stocks the same way.
export type { Stock };
