import { describe, expect, it } from "vitest";
import {
  GUIDE_MARKS, GUIDE_STEPS, accomplishments, applyGuideChange, campaign, currentObjective, doneCount, isEstablished, meanwhile, nextGoals, nextStep, readGuide, resourceGuide, stepState, whileWaiting,
  type GuideFacts, type GuideMark,
} from "./onboarding";
import { advise, capacityOf, emptyStock, newBase, powerOf, ratesPerMinute, startBuild, terrainOf, tutorialSteps, type BaseState, type Stock, type TerritoryOverview } from "./territory";

const NOW = 1_000_000;
const terrain = terrainOf("mountain", 80);
const rich: Stock = { iron: 200, fuel: 150, crystal: 50, food: 80, research: 0 };

function facts(o: { bases?: BaseState[]; inventory?: Stock; collections?: number; marks?: GuideMark[]; starter?: boolean; named?: boolean; battles?: number } = {}): GuideFacts {
  const bases = o.bases ?? [];
  const inventory = o.inventory ?? rich;
  const territories = bases.map((base, i) => ({
    parcelId: `p${i}`, plotId: 100 + i, lat: 0, lng: 0, terrain, influence: 100, defenseLevel: 1, underAttack: false, base,
    rates: ratesPerMinute(base.buildings, terrain), capacity: capacityOf(base.buildings), power: powerOf(base.buildings), advice: advise({ base, terrain, inventory }),
  }));
  const overview: TerritoryOverview = {
    serverNow: NOW, inventory, starterAvailable: o.starter ?? bases.length === 0, collections: o.collections ?? 0, territories,
    advice: territories[0]?.advice ?? advise({ base: null, terrain: null, inventory }),
    tutorial: tutorialSteps({ territories: bases, hasTerritory: bases.length > 0, collections: o.collections ?? 0 }),
  };
  return { overview, marks: o.marks ?? [], commanderNamed: o.named ?? true, doctrine: null, battles: o.battles ?? 0 };
}
const base = (buildings: BaseState["buildings"], extra: Partial<BaseState> = {}): BaseState => ({ ...newBase(NOW), buildings, ...extra });

describe("guide progress storage", () => {
  it("round-trips through the lesson list without touching a lesson", () => {
    let list = ["planet-101"];
    list = applyGuideChange(list, { mark: "base" });
    list = applyGuideChange(list, { mark: "explore" });
    list = applyGuideChange(list, { mark: "base" });
    expect(readGuide(list)).toEqual({ status: "active", marks: ["explore", "base"] });
    list = applyGuideChange(list, { status: "paused" });
    expect(readGuide(list)).toEqual({ status: "paused", marks: ["explore", "base"] });
    list = applyGuideChange(list, { restart: true });
    expect(readGuide(list)).toEqual({ status: "active", marks: [] });
    expect(list[0]).toBe("planet-101");
  });

  it("reads a player who never opened it, and ignores entries it does not know", () => {
    expect(readGuide(["planet-101"])).toEqual({ status: "none", marks: [] });
    expect(readGuide(["guide:claim", "guide:unknown", "guide:status=what"])).toEqual({ status: "none", marks: [] });
  });
});

describe("the order of objectives", () => {
  it("walks a new player from landfall to their own goals", () => {
    expect(nextStep(facts())).toBe("explore");
    expect(nextStep(facts({ marks: ["explore"] }))).toBe("claim");
    const land = base({});
    expect(nextStep(facts({ bases: [land] }))).toBe("base");
    const read: GuideMark[] = ["explore", "base", "resources"];
    expect(nextStep(facts({ bases: [land], marks: read }))).toBe("headquarters");
    expect(nextStep(facts({ bases: [base({ headquarters: 1 })], marks: read }))).toBe("mine");
    const working = base({ headquarters: 1, mine: 1 });
    expect(nextStep(facts({ bases: [working], marks: read }))).toBe("collect");
    expect(nextStep(facts({ bases: [working], collections: 1, marks: read }))).toBe("commander");
    expect(nextStep(facts({ bases: [working], collections: 1, marks: [...read, "commander", "battle", "market"] }))).toBe("next");
    expect(nextStep(facts({ bases: [working], collections: 1, marks: [...GUIDE_MARKS] }))).toBeNull();
  });

  it("counts what was already done before the guide started", () => {
    const f = facts({ bases: [base({ headquarters: 1, mine: 1 })], collections: 3 });
    expect(doneCount(f)).toBe(5); // explore, claim, headquarters, mine, collect
    expect(nextStep(f)).toBe("base");
  });

  it("never traps a player: put-off objectives are passed over and the end is still reached", () => {
    const f = facts({ marks: ["explore", "base", "resources", "commander", "battle", "market"], starter: false });
    expect(nextStep(f)).toBe("claim");
    expect(nextStep(f, ["claim", "headquarters", "mine", "collect"])).toBe("next");
    // From any reachable state, putting off whatever comes next ends at the last step.
    let putOff: (typeof GUIDE_STEPS)[number][] = [];
    for (let i = 0; i < GUIDE_STEPS.length; i++) { const s = nextStep(facts({ starter: false }), putOff); if (s && s !== "next") putOff = [...putOff, s]; }
    expect(nextStep(facts({ starter: false }), putOff)).toBe("next");
  });
});

describe("whether an objective can be done now", () => {
  it("agrees with the rule the server enforces for every building objective", () => {
    for (const inventory of [rich, emptyStock(), { ...rich, iron: 55 }]) {
      for (const buildings of [{}, { headquarters: 1 }]) {
        for (const type of ["headquarters", "mine"] as const) {
          const b = base(buildings);
          const state = stepState(type, facts({ bases: [b], inventory }));
          if (state.kind === "done") continue;
          expect(state.kind === "ready", `${type} ${JSON.stringify(buildings)} ${inventory.iron}`).toBe(startBuild(b, type, 1, inventory, NOW).ok);
        }
      }
    }
  });

  it("explains a missing territory, missing resources and a running construction", () => {
    expect(stepState("headquarters", facts())).toEqual({ kind: "blocked", reason: "You need a territory first." });
    expect(stepState("claim", facts({ starter: false })).kind).toBe("blocked");
    expect(stepState("headquarters", facts({ bases: [base({})], inventory: { ...rich, iron: 10 } }))).toEqual({ kind: "blocked", reason: "You need 50 iron more." });
    const building = base({}, { construction: { type: "headquarters", level: 1, startedAt: NOW, completesAt: NOW + 20_000 } });
    expect(stepState("headquarters", facts({ bases: [building] }))).toMatchObject({ kind: "waiting", until: NOW + 20_000 });
    expect(stepState("mine", facts({ bases: [building] })).kind).toBe("waiting");
  });

  it("knows when there is something to collect", () => {
    expect(stepState("collect", facts({ bases: [base({ headquarters: 1 })] })).kind).toBe("blocked");
    const waiting = stepState("collect", facts({ bases: [base({ headquarters: 1, mine: 1 })] }));
    expect(waiting.kind).toBe("waiting");
    if (waiting.kind === "waiting") expect(waiting.until!).toBeGreaterThan(NOW);
    expect(stepState("collect", facts({ bases: [base({ headquarters: 1, mine: 1 }, { stock: { ...emptyStock(), iron: 1 } })] })).kind).toBe("ready");
  });

  it("offers something else to do during a timer", () => {
    const building = base({}, { construction: { type: "headquarters", level: 1, startedAt: NOW, completesAt: NOW + 20_000 } });
    expect(meanwhile("headquarters", facts({ bases: [building], marks: ["explore", "base", "resources"] }))).toBe("commander");
    expect(meanwhile("headquarters", facts({ bases: [building], marks: [...GUIDE_MARKS] }))).toBeNull();
  });
});

describe("who gets the guide by themselves", () => {
  it("leaves established players alone", () => {
    expect(isEstablished(facts())).toBe(false);
    expect(isEstablished(facts({ bases: [base({})] }))).toBe(false);
    expect(isEstablished(facts({ bases: [base({ headquarters: 1 })] }))).toBe(true);
    expect(isEstablished(facts({ bases: [base({}), base({})] }))).toBe(true);
    expect(isEstablished(facts({ battles: 1 }))).toBe(true);
  });
});

describe("what the guide says", () => {
  it("describes each resource from the real costs", () => {
    const by = Object.fromEntries(resourceGuide().map((r) => [r.resource, r]));
    expect(by.iron).toMatchObject({ from: "Mine", use: "every building" });
    expect(by.fuel.use).toBe("every building");
    expect(by.research).toMatchObject({ from: "Research Facility", use: "every upgrade" });
    expect(by.food.use).toBe("Warehouse, Research Facility");
  });

  it("suggests goals that fit the player", () => {
    expect(nextGoals(facts({ named: false })).map((g) => g.id)).toEqual(["land", "name", "defence", "lessons"]);
    // Not loaded yet is not "none": nothing about the Commander is advised until the answer is in.
    const unknown = { ...facts({ named: false }), commanderUnknown: true };
    expect(nextGoals(unknown, 9).map((g) => g.id)).not.toContain("name");
    expect(nextGoals(unknown, 9).map((g) => g.id)).not.toContain("doctrine");
    const command = campaign(unknown).find((c) => c.id === "command")!.objectives;
    expect(command.filter((o) => o.id === "name" || o.id === "doctrine").map((o) => o.state.kind)).toEqual(["blocked", "blocked"]);
    const f = facts({ bases: [base({ headquarters: 1, mine: 1 })], collections: 1 });
    expect(nextGoals(f)[0]).toMatchObject({ id: "advice", title: f.overview.advice.title });
    expect(nextGoals(f)).toHaveLength(4);
  });
});

describe("the campaign after the guide", () => {
  const now = (f: GuideFacts) => { const c = currentObjective(campaign(f)); return c && `${c.chapter.id}/${c.objective.id}`; };

  it("starts where the player really is, not at the beginning", () => {
    expect(now(facts({ bases: [base({})] }))).toBe("establishment/headquarters-1");
    expect(now(facts({ bases: [base({ headquarters: 1, mine: 1, power_plant: 1 })], collections: 1 }))).toBe("self-sufficiency/farm-1");
  });

  it("offers something that can be done now before something that has to wait", () => {
    const poor = facts({ bases: [base({ headquarters: 1, mine: 1, power_plant: 1 })], collections: 1, inventory: { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 } });
    const c = currentObjective(campaign(poor))!;
    expect(c.objective.state).toMatchObject({ kind: "blocked", reason: expect.stringContaining("You need") });
    const building = facts({ bases: [base({ headquarters: 1 }, { construction: { type: "mine", level: 1, startedAt: NOW, completesAt: NOW + 5000 } })] });
    expect(currentObjective(campaign(building))!.objective.state.kind).toBe("waiting");
  });

  it("says how long saving up takes, or that the goods are already waiting, and what to do meanwhile", () => {
    const none = { iron: 0, fuel: 100, crystal: 0, food: 100, research: 0 };
    const mining = base({ headquarters: 1, mine: 1, power_plant: 1 });
    const poor = facts({ bases: [mining], collections: 1, inventory: none });
    const farm = currentObjective(campaign(poor))!.objective;
    expect(farm.state).toMatchObject({ reason: expect.stringMatching(/^You need 30 iron more, about \d+ min of production\.$/) });
    expect(whileWaiting(poor, farm)!.id).toBe("doctrine");
    expect(whileWaiting({ ...poor, doctrine: "sentinel" }, farm)!.id).toBe("lessons");
    expect(whileWaiting({ ...poor, doctrine: "sentinel", lessons: 1 }, farm)!.id).toBe("expand");
    const stocked = facts({ bases: [{ ...mining, stock: { ...emptyStock(), iron: 31 } }], collections: 1, inventory: none });
    expect(currentObjective(campaign(stocked))!.objective.state).toMatchObject({ reason: "You need 30 iron more. It is waiting in your base: collect it." });
    const ready = facts({ bases: [mining], collections: 1 });
    expect(whileWaiting(ready, currentObjective(campaign(ready))!.objective)).toBeNull();
  });

  it("never makes land, officers or battles a condition", () => {
    const nearly = { ...facts({ bases: [base({ headquarters: 3, mine: 3, power_plant: 1, farm: 1, warehouse: 1, research_facility: 1 })], collections: 1 }), doctrine: "sentinel" as const, lessons: 1 };
    expect(now(nearly)).toBe("influence/developed");
    const full = base({ headquarters: 3, mine: 3, power_plant: 3, farm: 3, warehouse: 3, research_facility: 3 });
    const f = { ...facts({ bases: [full], collections: 1 }), doctrine: "sentinel" as const, lessons: 1 };
    expect(campaign(f).every((c) => c.complete)).toBe(true);
    expect(now(f)).toBeNull();
    expect(campaign(f).flatMap((c) => c.objectives).filter((o) => o.optional).map((o) => o.id)).toEqual(["officer", "battle", "second", "trade", "faction", "victory"]);
  });

  it("lists only what the player has really done", () => {
    expect(accomplishments(facts())).toEqual([]);
    expect(accomplishments(facts({ bases: [base({ headquarters: 1 })] }))).toEqual(["Territory claimed: plot #100", "Headquarters constructed"]);
    expect(accomplishments(facts({ bases: [base({ headquarters: 1, mine: 1 })], collections: 1, marks: ["commander", "battle"] }))).toHaveLength(5);
  });
});
