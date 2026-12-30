/**
 * Living Territory rules: terrain, buildings, production, construction and the
 * rule-based advisor. Pure functions only. The server is the authority and calls
 * these with its own clock; the client uses them to label costs and timers.
 */
import { biomeBonuses, type BiomeType } from "./schema";
import { accrueRewardProgress } from "./baseRewards";

export const BUILDING_TYPES = [
  "headquarters",
  "mine",
  "farm",
  "power_plant",
  "warehouse",
  "research_facility",
] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

export const TERRITORY_RESOURCES = ["iron", "fuel", "crystal", "food", "research"] as const;
export type TerritoryResource = (typeof TERRITORY_RESOURCES)[number];
export type Stock = Record<TerritoryResource, number>;
export type Cost = Partial<Stock>;

export const MAX_BUILDING_LEVEL = 3;
export const STARTER_FOOD = 80;

export const BUILDING_INFO: Record<BuildingType, { name: string; description: string }> = {
  headquarters: { name: "Headquarters", description: "The heart of a base. Its level caps every other building." },
  mine: { name: "Mine", description: "Produces iron and crystal. Better on rich, mineral terrain." },
  farm: { name: "Farm", description: "Produces food. Better on fertile land." },
  power_plant: { name: "Power Plant", description: "Supplies power and refines fuel." },
  warehouse: { name: "Warehouse", description: "Raises how much each resource can pile up." },
  research_facility: { name: "Research Facility", description: "Produces research, needed for upgrades." },
};

const FERTILITY: Record<BiomeType, number> = {
  plains: 1.5,
  forest: 1.3,
  swamp: 1.1,
  water: 0.8,
  volcanic: 0.7,
  mountain: 0.6,
  tundra: 0.5,
  desert: 0.4,
};

export interface Terrain {
  biome: BiomeType;
  richness: number;
  ore: number;
  fuel: number;
  crystal: number;
  fertility: number;
  /** The plot's purchased yield upgrade (1 = none). Scales iron, fuel and crystal, never food or research. */
  yield: number;
  /** What the officers posted here add (shared/officers.ts). Missing or null: nothing, exactly the rules without officers. */
  crew?: Crew | null;
}

/** Hundredths of a percent, worked out by the server when a post changes and kept with the base. Always applied forward in time only. */
export interface Crew {
  make?: Partial<Record<TerritoryResource, number>>;
  power?: number;
  storage?: number;
  /** Shorter construction, for works started from now on. */
  build?: number;
  /** Whole defence levels while an attack is launched. */
  defense?: number;
}
const more = (bp: number | undefined) => 1 + (bp ?? 0) / 10_000;

export function terrainOf(biome: BiomeType, richness: number, yieldMultiplier = 1): Terrain {
  const b = biomeBonuses[biome];
  return { biome, richness, ore: b.ironMod, fuel: b.fuelMod, crystal: b.crystalMod, fertility: FERTILITY[biome], yield: yieldMultiplier > 0 ? yieldMultiplier : 1 };
}

export interface Construction {
  type: BuildingType;
  level: number;
  startedAt: number;
  completesAt: number;
}

export type Buildings = Partial<Record<BuildingType, number>>;

export interface BaseState {
  buildings: Buildings;
  construction: Construction | null;
  /** Produced but not yet collected. Fractions are kept between collections. */
  stock: Stock;
  accruedAt: number;
  /**
   * Rare-drop progress in whole-and-fractional rolls (see shared/baseRewards.ts).
   * It grows only with productive Mine time and is spent only by a collection
   * that moves resources. Missing on rows saved before this existed (read as 0).
   */
  rewardProgress?: number;
}

export function emptyStock(): Stock {
  return { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
}

export function newBase(now: number): BaseState {
  return { buildings: {}, construction: null, stock: emptyStock(), accruedAt: now, rewardProgress: 0 };
}

const level = (b: Buildings, t: BuildingType) => b[t] ?? 0;

/** Storage cap, applied to each resource separately. */
export function capacityOf(b: Buildings, crew?: Crew | null): number {
  const base = 100 + 200 * level(b, "headquarters") + 400 * level(b, "warehouse");
  return crew?.storage ? Math.floor(base * more(crew.storage)) : base;
}

export function powerOf(b: Buildings, crew?: Crew | null): { supply: number; demand: number; efficiency: number } {
  const plain = 10 * level(b, "headquarters") + 25 * level(b, "power_plant");
  const supply = crew?.power ? Math.round(plain * more(crew.power) * 10) / 10 : plain;
  const demand =
    8 * level(b, "mine") + 5 * level(b, "farm") + 12 * level(b, "research_facility") + 2 * level(b, "warehouse");
  return { supply, demand, efficiency: demand > supply ? supply / demand : 1 };
}

export function ratesPerMinute(b: Buildings, terrain: Terrain): Stock {
  const rich = terrain.richness / 100;
  const { efficiency } = powerOf(b, terrain.crew);
  const y = terrain.yield ?? 1; // older clients/snapshots without the field
  const rates: Stock = {
    iron: 8 * level(b, "mine") * terrain.ore * rich * efficiency * y,
    crystal: 1 * level(b, "mine") * terrain.crystal * rich * efficiency * y,
    fuel: 4 * level(b, "power_plant") * terrain.fuel * y,
    food: 5 * level(b, "farm") * terrain.fertility * efficiency,
    research: 2 * level(b, "research_facility") * efficiency,
  };
  if (terrain.crew?.make) for (const r of TERRITORY_RESOURCES) rates[r] *= more(terrain.crew.make[r]);
  return rates;
}

/**
 * Minutes of `minutes` in which a Mine actually produced: it exists, it is powered
 * (rate above zero) and its iron or crystal store still had room. A Mine that sits
 * full or unpowered earns no reward progress.
 */
export function productiveMineMinutes(stock: Stock, rates: Stock, cap: number, minutes: number, hasMine: boolean): number {
  if (!hasMine || !(minutes > 0)) return 0;
  const untilFull = (r: "iron" | "crystal") => (rates[r] > 0 ? Math.max(0, (cap - stock[r]) / rates[r]) : 0);
  const room = Math.max(untilFull("iron"), untilFull("crystal"));
  return Math.min(minutes, room);
}

function produce(state: BaseState, terrain: Terrain, until: number): BaseState {
  const minutes = (until - state.accruedAt) / 60_000;
  if (minutes <= 0) return state;
  const cap = capacityOf(state.buildings, terrain.crew);
  const rates = ratesPerMinute(state.buildings, terrain);
  const stock = { ...state.stock };
  const productive = productiveMineMinutes(state.stock, rates, cap, minutes, level(state.buildings, "mine") > 0);
  for (const r of TERRITORY_RESOURCES) {
    // Never shrink what is already stored, even if it sits above the cap.
    stock[r] = Math.max(stock[r], Math.min(cap, stock[r] + rates[r] * minutes));
  }
  return { ...state, stock, accruedAt: until, rewardProgress: accrueRewardProgress(state.rewardProgress ?? 0, productive) };
}

/**
 * Advance a base to `now`. A construction finishing inside the window splits it,
 * so the old levels produce before it and the new ones after. Calling it again
 * with the same `now` changes nothing.
 */
export function settle(state: BaseState, terrain: Terrain, now: number): BaseState {
  let s = state;
  const c = s.construction;
  if (c && c.completesAt <= now) {
    s = produce(s, terrain, c.completesAt);
    s = { ...s, buildings: { ...s.buildings, [c.type]: c.level }, construction: null };
  }
  return produce(s, terrain, now);
}

const BASE_COST: Record<BuildingType, Cost> = {
  headquarters: { iron: 60, fuel: 40 },
  mine: { iron: 50, fuel: 20 },
  power_plant: { iron: 60, fuel: 10 },
  farm: { iron: 30, fuel: 20 },
  warehouse: { iron: 60, fuel: 20, food: 20 },
  research_facility: { iron: 80, fuel: 40, food: 30, crystal: 10 },
};

const LEVEL_EXTRAS: Record<number, { factor: number; research: number; crystal: number }> = {
  1: { factor: 1, research: 0, crystal: 0 },
  2: { factor: 2.5, research: 15, crystal: 0 },
  3: { factor: 5, research: 40, crystal: 10 },
};

export function costOf(type: BuildingType, targetLevel: number): Cost {
  const { factor, research, crystal } = LEVEL_EXTRAS[targetLevel];
  const cost: Cost = {};
  for (const r of TERRITORY_RESOURCES) {
    const amount =
      Math.round((BASE_COST[type][r] ?? 0) * factor) +
      (r === "research" ? research : 0) +
      (r === "crystal" ? crystal : 0);
    if (amount > 0) cost[r] = amount;
  }
  return cost;
}

/** Short timers, tuned for TestNet play-testing. */
export function buildSeconds(type: BuildingType, targetLevel: number, crew?: Crew | null): number {
  const plain = targetLevel === 1 ? (type === "headquarters" ? 20 : 30) : targetLevel === 2 ? 90 : 240;
  return crew?.build ? Math.ceil(plain * (1 - crew.build / 10_000)) : plain;
}

export function missingFor(cost: Cost, have: Stock): Cost {
  const missing: Cost = {};
  for (const r of TERRITORY_RESOURCES) {
    const gap = (cost[r] ?? 0) - have[r];
    if (gap > 0) missing[r] = gap;
  }
  return missing;
}

export function describeCost(cost: Cost): string {
  return TERRITORY_RESOURCES.filter((r) => cost[r]).map((r) => `${cost[r]} ${r}`).join(", ");
}

/** Why `type` cannot be started (rules only, not funds), or null when it can. */
export function buildBlocker(state: BaseState, type: BuildingType): string | null {
  if (state.construction) return "Something is already being built here";
  const next = level(state.buildings, type) + 1;
  if (next > MAX_BUILDING_LEVEL) return "Already at the highest level";
  const hq = level(state.buildings, "headquarters");
  if (type !== "headquarters") {
    if (hq === 0) return "Build a Headquarters first";
    if (next > hq) return `Upgrade the Headquarters to level ${next} first`;
  }
  return null;
}

/**
 * Start building the next level of `type`. `targetLevel` is what the player saw,
 * so a repeated request cannot buy a second level by accident.
 */
export function startBuild(
  state: BaseState,
  type: BuildingType,
  targetLevel: number,
  inventory: Stock,
  now: number,
  crew?: Crew | null,
): { ok: true; state: BaseState; cost: Cost } | { ok: false; error: string } {
  const blocker = buildBlocker(state, type);
  if (blocker) return { ok: false, error: blocker };
  if (targetLevel !== level(state.buildings, type) + 1) {
    return { ok: false, error: "That level is already built" };
  }
  const cost = costOf(type, targetLevel);
  const missing = missingFor(cost, inventory);
  if (Object.keys(missing).length) return { ok: false, error: `Not enough resources: need ${describeCost(missing)} more` };
  return {
    ok: true,
    cost,
    state: {
      ...state,
      construction: { type, level: targetLevel, startedAt: now, completesAt: now + buildSeconds(type, targetLevel, crew) * 1000 },
    },
  };
}

/**
 * True when starting this would leave a base with no Mine and too little to build one. Iron comes only from a Mine, so
 * the player would then depend on trade. Allowed, but worth saying before it happens.
 */
export function leavesNoMine(state: BaseState, type: BuildingType, inventory: Stock): boolean {
  if (type === "mine" || type === "headquarters" || level(state.buildings, "mine") > 0) return false;
  const cost = costOf(type, level(state.buildings, type) + 1), mine = costOf("mine", 1);
  return TERRITORY_RESOURCES.some((r) => inventory[r] >= (mine[r] ?? 0) && inventory[r] - (cost[r] ?? 0) < (mine[r] ?? 0));
}

/** Move whole units out of the base's stock. Fractions stay behind. */
export function collectStock(state: BaseState): { state: BaseState; moved: Stock } {
  const moved = emptyStock();
  const stock = { ...state.stock };
  for (const r of TERRITORY_RESOURCES) {
    moved[r] = Math.floor(stock[r]);
    stock[r] -= moved[r];
  }
  return { state: { ...state, stock }, moved };
}

export interface Advice {
  code: "claim_starter" | "build" | "collect" | "wait" | "done";
  title: string;
  detail: string;
  building?: BuildingType;
}

const PRIORITY: BuildingType[] = ["mine", "power_plant", "farm", "warehouse", "research_facility"];

/** The rule-based commander: one next step for one territory. */
export function advise(input: { base: BaseState | null; terrain: Terrain | null; inventory: Stock }): Advice {
  const { base, terrain, inventory } = input;
  if (!base || !terrain) {
    return { code: "claim_starter", title: "Claim your first territory", detail: "You need land before you can build." };
  }
  const stored = TERRITORY_RESOURCES.reduce((n, r) => n + Math.floor(base.stock[r]), 0);
  const cap = capacityOf(base.buildings, terrain.crew);
  const full = TERRITORY_RESOURCES.filter((r) => base.stock[r] >= cap);
  if (full.length) {
    return { code: "collect", title: "Collect your production", detail: `Storage is full for ${full.join(", ")}; production of it has stopped.` };
  }
  if (base.construction) {
    const { type, level: lv } = base.construction;
    return { code: "wait", title: `${BUILDING_INFO[type].name} level ${lv} is under construction`, detail: "Come back when the timer ends." };
  }

  const hq = level(base.buildings, "headquarters");
  const power = powerOf(base.buildings, terrain.crew);
  const wanted: BuildingType[] = [];
  if (hq === 0) wanted.push("headquarters");
  else {
    if (power.efficiency < 1 && !buildBlocker(base, "power_plant")) wanted.push("power_plant");
    wanted.push(...PRIORITY.filter((t) => level(base.buildings, t) === 0));
    if (hq < MAX_BUILDING_LEVEL) wanted.push("headquarters");
    wanted.push(...PRIORITY.filter((t) => level(base.buildings, t) < hq));
    if (power.efficiency < 1) wanted.push("headquarters");
  }

  const target = wanted.find((t) => !buildBlocker(base, t));
  if (!target) return { code: "done", title: "Base fully developed", detail: "Keep collecting, or expand to another territory." };

  const next = level(base.buildings, target) + 1;
  const name = BUILDING_INFO[target].name;
  const verb = next === 1 ? "Build" : "Upgrade";
  const missing = missingFor(costOf(target, next), inventory);
  if (!Object.keys(missing).length) {
    const why =
      target === "power_plant" && power.efficiency < 1
        ? `Power is short: production is running at ${Math.round(power.efficiency * 100)}%.`
        : BUILDING_INFO[target].description;
    return { code: "build", building: target, title: `${verb} the ${name}`, detail: why };
  }
  const afterCollect = { ...inventory };
  for (const r of TERRITORY_RESOURCES) afterCollect[r] += Math.floor(base.stock[r]);
  if (stored > 0 && !Object.keys(missingFor(costOf(target, next), afterCollect)).length) {
    return { code: "collect", title: "Collect your production", detail: `It covers the ${name}.` };
  }
  const rates = ratesPerMinute(base.buildings, terrain);
  const stuck = TERRITORY_RESOURCES.filter((r) => missing[r] && rates[r] === 0);
  const minutes = Math.ceil(
    Math.max(0, ...TERRITORY_RESOURCES.filter((r) => missing[r] && rates[r] > 0).map((r) => (missingFor(costOf(target, next), afterCollect)[r] ?? 0) / rates[r])),
  );
  return {
    code: "wait",
    building: target,
    title: `Save up for the ${name}`,
    detail: stuck.length
      ? `Still need ${describeCost(missing)}. Nothing here produces ${stuck.join(", ")} yet; mine or trade for it.`
      : `Still need ${describeCost(missing)}: about ${minutes} min of production.`,
  };
}

export interface TutorialStep {
  id: string;
  label: string;
  done: boolean;
}

export function tutorialSteps(input: { territories: BaseState[]; hasTerritory: boolean; collections: number }): TutorialStep[] {
  const has = (t: BuildingType, min = 1) => input.territories.some((b) => level(b.buildings, t) >= min);
  return [
    { id: "claim", label: "Claim a territory", done: input.hasTerritory },
    { id: "headquarters", label: "Build a Headquarters", done: has("headquarters") },
    { id: "mine", label: "Build a Mine", done: has("mine") },
    { id: "power", label: "Build a Power Plant", done: has("power_plant") },
    { id: "collect", label: "Collect your first production", done: input.collections > 0 },
    { id: "upgrade", label: "Upgrade any building to level 2", done: BUILDING_TYPES.some((t) => has(t, 2)) },
  ];
}

// ── What the server sends the client ─────────────────────────────────────────

export interface TerritoryView {
  parcelId: string;
  plotId: number;
  lat: number;
  lng: number;
  terrain: Terrain;
  influence: number;
  defenseLevel: number;
  underAttack: boolean;
  base: BaseState;
  rates: Stock;
  capacity: number;
  power: { supply: number; demand: number; efficiency: number };
  advice: Advice;
}

export interface TerritoryOverview {
  serverNow: number;
  inventory: Stock;
  starterAvailable: boolean;
  collections: number;
  territories: TerritoryView[];
  advice: Advice;
  tutorial: TutorialStep[];
}

export interface MapBase {
  parcelId: string;
  plotId: number;
  lat: number;
  lng: number;
  ownerId: string;
  buildings: Buildings;
  constructing: BuildingType | null;
  /** Timing of that construction, so the planet can show its progress. */
  construction: { level: number; startedAt: number; completesAt: number } | null;
}
