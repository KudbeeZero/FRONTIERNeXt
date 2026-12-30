import { describe, it, expect } from "vitest";
import {
  advise,
  buildBlocker,
  buildSeconds,
  capacityOf,
  collectStock,
  costOf,
  emptyStock,
  leavesNoMine,
  newBase,
  powerOf,
  ratesPerMinute,
  settle,
  startBuild,
  terrainOf,
  tutorialSteps,
  type BaseState,
} from "./territory";

const T0 = 1_000_000;
const MIN = 60_000;
const plains = terrainOf("plains", 100);
const rich: ReturnType<typeof emptyStock> = { iron: 1000, fuel: 1000, crystal: 1000, food: 1000, research: 1000 };

const base = (buildings: BaseState["buildings"], extra: Partial<BaseState> = {}): BaseState => ({
  ...newBase(T0),
  buildings,
  ...extra,
});

describe("terrain", () => {
  it("makes land differ by biome", () => {
    expect(terrainOf("mountain", 80).ore).toBeGreaterThan(terrainOf("desert", 80).ore);
    expect(terrainOf("plains", 80).fertility).toBeGreaterThan(terrainOf("desert", 80).fertility);
  });

  it("scales mine output with richness", () => {
    const b = { headquarters: 1, mine: 1 };
    expect(ratesPerMinute(b, terrainOf("plains", 100)).iron).toBe(8);
    expect(ratesPerMinute(b, terrainOf("plains", 50)).iron).toBe(4);
  });
});

describe("power and storage", () => {
  it("slows production when demand is above supply", () => {
    const b = { headquarters: 1, mine: 1, farm: 1 };
    expect(powerOf(b)).toMatchObject({ supply: 10, demand: 13 });
    expect(ratesPerMinute(b, plains).iron).toBeCloseTo(8 * (10 / 13));
    expect(powerOf({ ...b, power_plant: 1 }).efficiency).toBe(1);
  });

  it("raises storage with headquarters and warehouse", () => {
    expect(capacityOf({ headquarters: 1 })).toBe(300);
    expect(capacityOf({ headquarters: 1, warehouse: 1 })).toBe(700);
  });
});

describe("settle (offline production)", () => {
  it("produces for the time that passed", () => {
    const s = settle(base({ headquarters: 1, mine: 1 }), plains, T0 + 10 * MIN);
    expect(s.stock.iron).toBeCloseTo(80);
    expect(s.accruedAt).toBe(T0 + 10 * MIN);
  });

  it("stops at the storage cap however long the player is away", () => {
    const s = settle(base({ headquarters: 1, mine: 1 }), plains, T0 + 30 * 24 * 60 * MIN);
    expect(s.stock.iron).toBe(300);
  });

  it("never pays the same time twice", () => {
    const once = settle(base({ headquarters: 1, mine: 1 }), plains, T0 + 5 * MIN);
    expect(settle(once, plains, T0 + 5 * MIN).stock).toEqual(once.stock);
    expect(settle(once, plains, T0).stock).toEqual(once.stock);
  });

  it("only produces from a new building after it is finished", () => {
    const building = base(
      { headquarters: 1 },
      { construction: { type: "mine", level: 1, startedAt: T0, completesAt: T0 + 4 * MIN } },
    );
    const s = settle(building, plains, T0 + 10 * MIN);
    expect(s.buildings.mine).toBe(1);
    expect(s.construction).toBeNull();
    expect(s.stock.iron).toBeCloseTo(8 * 6);
  });

  it("keeps building until the timer ends", () => {
    const building = base(
      { headquarters: 1 },
      { construction: { type: "mine", level: 1, startedAt: T0, completesAt: T0 + 4 * MIN } },
    );
    const s = settle(building, plains, T0 + 3 * MIN);
    expect(s.buildings.mine).toBeUndefined();
    expect(s.construction).not.toBeNull();
    expect(s.stock.iron).toBe(0);
  });
});

describe("construction", () => {
  it("needs a headquarters first and caps other buildings at its level", () => {
    expect(buildBlocker(newBase(T0), "mine")).toMatch(/Headquarters first/);
    expect(buildBlocker(base({ headquarters: 1, mine: 1 }), "mine")).toMatch(/level 2 first/);
    expect(buildBlocker(base({ headquarters: 3, mine: 3 }), "mine")).toMatch(/highest/);
  });

  it("charges the cost and starts a timer", () => {
    const r = startBuild(newBase(T0), "headquarters", 1, rich, T0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cost).toEqual(costOf("headquarters", 1));
    expect(r.state.construction?.completesAt).toBe(T0 + buildSeconds("headquarters", 1) * 1000);
  });

  it("refuses without enough resources, while busy, or for a level already bought", () => {
    expect(startBuild(newBase(T0), "headquarters", 1, emptyStock(), T0)).toMatchObject({ ok: false });
    const busy = base({ headquarters: 1 }, { construction: { type: "mine", level: 1, startedAt: T0, completesAt: T0 + MIN } });
    expect(startBuild(busy, "farm", 1, rich, T0)).toMatchObject({ ok: false });
    expect(startBuild(base({ headquarters: 1 }), "headquarters", 1, rich, T0)).toMatchObject({
      ok: false,
      error: "That level is already built",
    });
  });

  it("needs research for upgrades", () => {
    expect(costOf("mine", 1).research).toBeUndefined();
    expect(costOf("mine", 2).research).toBeGreaterThan(0);
  });
});

describe("collect", () => {
  it("moves whole units and keeps the fraction", () => {
    const { state, moved } = collectStock(base({}, { stock: { ...emptyStock(), iron: 10.75 } }));
    expect(moved.iron).toBe(10);
    expect(state.stock.iron).toBeCloseTo(0.75);
    expect(collectStock(state).moved.iron).toBe(0);
  });
});

describe("advisor", () => {
  const say = (b: BaseState | null, inventory = rich) => advise({ base: b, terrain: b ? plains : null, inventory });

  it("walks a new player through the opening", () => {
    expect(say(null).code).toBe("claim_starter");
    expect(say(newBase(T0))).toMatchObject({ code: "build", building: "headquarters" });
    expect(say(base({ headquarters: 1 }))).toMatchObject({ code: "build", building: "mine" });
    expect(say(base({ headquarters: 1, mine: 1 }))).toMatchObject({ code: "build", building: "power_plant" });
  });

  it("puts power first when it is short", () => {
    expect(say(base({ headquarters: 1, mine: 1, farm: 1 }))).toMatchObject({ building: "power_plant" });
  });

  it("says to collect when storage is full", () => {
    expect(say(base({ headquarters: 1, mine: 1 }, { stock: { ...emptyStock(), iron: 300 } })).code).toBe("collect");
  });

  it("says to collect when the stock would pay for the next step", () => {
    const b = base({ headquarters: 1 }, { stock: { ...emptyStock(), iron: 80, fuel: 40 } });
    expect(say(b, emptyStock()).code).toBe("collect");
  });

  it("says to wait when something is being built", () => {
    const b = base({}, { construction: { type: "headquarters", level: 1, startedAt: T0, completesAt: T0 + MIN } });
    expect(say(b).code).toBe("wait");
  });
});

describe("tutorial", () => {
  it("ticks steps off from real state", () => {
    const steps = tutorialSteps({ hasTerritory: true, collections: 0, territories: [base({ headquarters: 2 })] });
    expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual(["claim", "headquarters", "upgrade"]);
  });
});

describe("leavesNoMine", () => {
  const start = { iron: 140, fuel: 110, crystal: 50, food: 80, research: 0 }; // after the first Headquarters
  const hq = { ...newBase(0), buildings: { headquarters: 1 } };
  it("warns only when a purchase takes away the last chance of a Mine", () => {
    expect(leavesNoMine(hq, "power_plant", start)).toBe(false); // 80 iron left, a Mine is 50
    expect(leavesNoMine(hq, "power_plant", { ...start, iron: 100 })).toBe(true);
    expect(leavesNoMine(hq, "mine", { ...start, iron: 60 })).toBe(false);
    expect(leavesNoMine({ ...hq, buildings: { headquarters: 1, mine: 1 } }, "power_plant", { ...start, iron: 100 })).toBe(false);
    expect(leavesNoMine(hq, "power_plant", { ...start, iron: 45 })).toBe(false); // already too late: nothing to warn about
  });
});
