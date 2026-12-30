/**
 * The first half hour after the guide, played through the real rules: a player who does what the campaign suggests, looks
 * in every few seconds and collects. It must always have a next thing to do and must never get stuck, on any land.
 */
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Archetype } from "./commanderGenesisCatalog";
import { campaign, currentObjective, type GuideFacts } from "./onboarding";
import {
  STARTER_FOOD, TERRITORY_RESOURCES, advise, capacityOf, collectStock, emptyStock, missingFor, costOf, newBase, powerOf, ratesPerMinute,
  settle, startBuild, terrainOf, tutorialSteps, type BaseState, type BuildingType, type Stock, type Terrain,
} from "./territory";
import { biomeBonuses, type BiomeType } from "./schema";

interface Run { steps: [string, number][]; done: Record<string, number>; longestWait: number; waitingFor: string; stuckOn: string | null }

function facts(base: BaseState, terrain: Terrain, inventory: Stock, collections: number, now: number): GuideFacts {
  const advice = advise({ base, terrain, inventory });
  return {
    marks: [], commanderNamed: true, doctrine: "sentinel" as Archetype, battles: 0, lessons: 1, officers: 0,
    overview: {
      serverNow: now, inventory, starterAvailable: false, collections, advice,
      tutorial: tutorialSteps({ territories: [base], hasTerritory: true, collections }),
      territories: [{
        parcelId: "p", plotId: 1, lat: 0, lng: 0, terrain, influence: 100, defenseLevel: 1, underAttack: false, base,
        rates: ratesPerMinute(base.buildings, terrain), capacity: capacityOf(base.buildings), power: powerOf(base.buildings), advice,
      }],
    },
  };
}

export function play(biome: BiomeType, richness: number, minutes: number): Run {
  const terrain = terrainOf(biome, richness);
  let base = newBase(0), collections = 0, inventory: Stock = { ...emptyStock(), iron: 200, fuel: 150, crystal: 50, food: STARTER_FOOD };
  const run: Run = { steps: [], done: {}, longestWait: 0, waitingFor: "", stuckOn: null };
  let lastAct = 0;
  for (let now = 0; now <= minutes * 60_000; now += now < 1_800_000 ? 5_000 : 60_000) {
    base = settle(base, terrain, now);
    const chapters = campaign(facts(base, terrain, inventory, collections, now));
    for (const ch of chapters) if (ch.complete) run.done[ch.id] ??= now / 60_000;
    const next = currentObjective(chapters);
    if (!next) return run;
    const act = () => { lastAct = now; };
    if ((now - lastAct) / 60_000 > run.longestWait) { run.longestWait = (now - lastAct) / 60_000; run.waitingFor = next.objective.id; }
    if (TERRITORY_RESOURCES.some((r) => base.stock[r] >= 10) || (next.objective.id === "collect" && TERRITORY_RESOURCES.some((r) => base.stock[r] >= 1))) {
      const got = collectStock(base); base = got.state; collections++;
      inventory = { ...inventory }; for (const r of TERRITORY_RESOURCES) inventory[r] += got.moved[r];
    }
    const [type, level] = next.objective.id === "specialise" ? ["mine", (base.buildings.mine ?? 0) + 1] : next.objective.id.split("-");
    if (level === undefined || base.construction) continue;
    const built = startBuild(base, type as BuildingType, Number(level), inventory, now);
    if (built.ok) {
      act(); run.steps.push([next.objective.id, now / 60_000]); base = built.state; inventory = { ...inventory }; for (const r of TERRITORY_RESOURCES) inventory[r] -= built.cost[r] ?? 0;
    } else {
      const missing = missingFor(costOf(type as BuildingType, Number(level)), inventory), rates = ratesPerMinute(base.buildings, terrain);
      const never = TERRITORY_RESOURCES.filter((r) => missing[r] && rates[r] === 0 && base.stock[r] < 1);
      if (never.length) { run.stuckOn = `${next.objective.id}: ${never.join()}`; return run; }
    }
  }
  return run;
}

const BIOMES = Object.keys(biomeBonuses) as BiomeType[];

describe("following the campaign", () => {
  it("never runs into something that can no longer be paid for, on any land", () => {
    const stuck = BIOMES.flatMap((b) => [20, 50, 80, 100].map((r) => ({ b, r, on: play(b, r, 24 * 60).stuckOn }))).filter((x) => x.on);
    expect(stuck).toEqual([]);
  }, 30_000); // a day on every land: seconds of work on a busy computer
  it("reaches the last chapter in the end, on any land", () => {
    for (const b of BIOMES) expect(play(b, 50, 24 * 60).done.expansion, b).toBeDefined();
  });
  // PACING=<file> writes the timings, for balance discussions.
  if (process.env.PACING) it("table", () => {
    const f = (n?: number) => (n === undefined ? "-" : n.toFixed(1));
    writeFileSync(process.env.PACING!, BIOMES.flatMap((b) => [50, 80].map((r) => { const x = play(b, r, 24 * 60); return `${b.padEnd(9)} ${r}  ch1 ${f(x.done.establishment)}  ch2 ${f(x.done["self-sufficiency"])}  ch4 ${f(x.done.expansion)}  longest wait ${f(x.longestWait)} min (${x.waitingFor})\n     ${x.steps.map(([id, at]) => `${id} ${f(at)}`).join("  ")}`; })).join("\n"));
  });
});
