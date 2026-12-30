import { describe, expect, it } from "vitest";
import { ATTRIBUTES, COURSES, CREW_LIMIT_BP, DUTIES, HIGH_RATING, LEAD_LIMIT, MAX_HIGH, MAX_POINTS, RANKS, SPECIALISATIONS, SPECIALIST_AT, START_POINTS, allocationProblem, crewOf, dutyEffect, earnedQuals, leadEffect,
  overallOf, pointsEarned, pointsSpent, postProblem, potentialOf, promotionOf, ratingsOf, recommend, specialisationOf, startRatings, weaponProblem, xpOf, type Duty, type PostPlace, type Ratings } from "./officers";
import { buildSeconds, capacityOf, emptyStock, powerOf, ratesPerMinute, settle, terrainOf, type BaseState, type Crew } from "./territory";
import { COMMANDER_LOCK_MS } from "./schema";
import { WEAPON_BY_ID } from "./weapons";

const TIERS = ["sentinel", "phantom", "reaper"] as const, all = (n: number) => Object.fromEntries(ATTRIBUTES.map((a) => [a, n])) as Ratings;
const none = { service: {}, battles: { led: 0, won: 0 }, courses: {} };

describe("officer ratings and points", () => {
  it("gives every tier the same total start, so a dearer officer is different, not better at everything", () => {
    const extra = TIERS.map((t) => Object.values(startRatings(t)).reduce((a, b) => a + b, 0));
    expect(new Set(extra).size).toBe(1);
  });
  it("prices steps upward and never gives points away for nothing", () => {
    expect(pointsSpent("sentinel", {})).toBe(0);
    expect(pointsSpent("sentinel", { production: 20 })).toBe(20);
    expect(pointsSpent("sentinel", { production: 21 })).toBe(22);
    expect(pointsEarned(-5)).toBe(15);
    expect(pointsEarned(1e9)).toBe(MAX_POINTS);
  });
  it("refuses overspending, taking training back, unknown attributes, fractions, and ratings above the rank's limit", () => {
    const ask = (to: object, from: object = {}, rank = 0, xp = 0) => allocationProblem({ tier: "sentinel", rank, xp, from, to: to as never });
    expect(ask({ production: 15 })).toBeNull();
    expect(ask({ production: 16 })).toMatch(/16 points and 15/);
    expect(ask({ production: 3 }, { production: 4 })).toMatch(/Reassessment/);
    expect(ask({ luck: 1 })).toMatch(/Unknown/);
    expect(ask({ production: 1.5 })).toMatch(/not a valid/);
    expect(ask({ production: -1 })).toMatch(/not a valid/);
    expect(ask({ production: 21 }, {}, 0, 5000)).toMatch(/train to 60/);
    expect(ask({ production: 21 }, {}, 1, 5000)).toBeNull();
  });
  it("lets every new officer become any specialist with the points they start with", () => {
    for (const tier of TIERS) for (const focus of SPECIALISATIONS) expect(ratingsOf(tier, recommend({ tier, from: {}, points: START_POINTS, cap: 60, focus }))[focus.primary], `${tier} ${focus.id}`).toBeGreaterThanOrEqual(SPECIALIST_AT);
  });
  it("lets no officer be exceptional at more than two things, whatever they earn", () => {
    for (const tier of TIERS) for (const focus of SPECIALISATIONS) {
      const to = recommend({ tier, from: {}, points: MAX_POINTS, cap: 95, focus }), r = ratingsOf(tier, to);
      expect(allocationProblem({ tier, rank: 9, xp: 1e6, from: {}, to })).toBeNull();
      expect(ATTRIBUTES.filter((a) => r[a] > HIGH_RATING).length).toBeLessThanOrEqual(MAX_HIGH);
      expect(Math.max(...Object.values(r))).toBeLessThanOrEqual(95);
      expect(specialisationOf(r).primary?.primary, `${tier} ${focus.id}`).toBe(focus.primary);
    }
  });
  it("names no specialisation until something stands out, and never shows a potential below today's rating", () => {
    expect(specialisationOf(all(40)).primary).toBeNull();
    for (const tier of TIERS) expect(potentialOf(tier, {})).toBeGreaterThan(overallOf(startRatings(tier)));
  });
});

describe("ranks, experience and qualifications", () => {
  it("asks more at every rank and never lowers a limit", () => {
    for (let i = 1; i < RANKS.length; i++) for (const k of ["xp", "cap", "quals", "level", "leadership", "territories"] as const) expect(RANKS[i][k]).toBeGreaterThanOrEqual(RANKS[i - 1][k]);
  });
  it("promotes on the whole list of requirements only", () => {
    expect(promotionOf({ rank: 0, xp: 99, quals: {}, courses: {} }).ready).toBe(false);
    expect(promotionOf({ rank: 0, xp: 100, quals: {}, courses: {} }).ready).toBe(true);
    expect(promotionOf({ rank: 1, xp: 1e6, quals: {}, courses: { leadership: 1 } }).ready).toBe(false);
    expect(promotionOf({ rank: 1, xp: 300, quals: { iron_commander: 1 }, courses: { leadership: 1 } }).ready).toBe(true);
    expect(promotionOf({ rank: 9, xp: 1e6, quals: {}, courses: {} })).toMatchObject({ next: null, ready: false });
  });
  it("can be reached by a miner who never fights", () => {
    const record = { service: { mine: 60 * 60, territory: 40 * 60 }, battles: { led: 0, won: 0 }, courses: { leadership: 1 } };
    expect(promotionOf({ rank: 1, xp: xpOf(record), quals: earnedQuals(record), courses: record.courses }).ready).toBe(true);
  });
  it("teaches less with every repeat, so courses alone go nowhere", () => {
    for (const c of COURSES) for (let i = 1; i < c.xp.length; i++) expect(c.xp[i]).toBeLessThanOrEqual(c.xp[i - 1]);
    expect(xpOf(none)).toBe(0);
    expect(xpOf({ ...none, courses: { staff_studies: 5 } })).toBe(210);
    expect(xpOf({ service: { mine: 120 }, battles: { led: 2, won: 1 }, courses: {} })).toBe(10 + 80 + 40);
  });
  it("counts hours served, not hours nearly served", () => {
    expect(earnedQuals({ ...none, service: { mine: 59 } })).toEqual({});
    expect(earnedQuals({ ...none, service: { mine: 60 } })).toEqual({ iron_commander: 1 });
    expect(earnedQuals({ ...none, service: { mine: 60 * 501 } })).toEqual({ iron_commander: 5 });
  });
});

describe("what a post changes", () => {
  it("adds nothing for an untrained officer and never more than its limit", () => {
    for (const d of Object.keys(DUTIES) as Duty[]) {
      expect(dutyEffect(all(40), {}, d)).toMatchObject({ total: 0, defense: 0 });
      const best = dutyEffect(all(95), { iron_commander: 5, harvest_master: 5, power_architect: 5, supply_chain: 5, research_pioneer: 5, master_engineer: 5, planetary_governor: 5 }, d);
      expect(best.total).toBe(best.limit);
      expect(best.total).toBeLessThanOrEqual(1000);
      expect(best.defense).toBe(d === "territory" || d === "garrison" ? 1 : 0);
    }
  });
  it("cannot stack: one effect per post, a limit per resource, one defence level", () => {
    const top = (d: Duty) => dutyEffect(all(95), { iron_commander: 5, planetary_governor: 5 }, d);
    const crew = crewOf([top("mine"), top("mine"), top("territory"), top("territory"), top("garrison")])!;
    expect(crew.make!.iron).toBe(top("mine").total + top("territory").total);
    expect(crew.make!.iron).toBeLessThanOrEqual(CREW_LIMIT_BP);
    expect(crew.defense).toBe(1);
    expect(crewOf([])).toBeNull();
    expect(crewOf([top("garrison")])).toBeNull();
  });
  it("keeps a leader's whole addition under one troop, and rest above 85%", () => {
    const w = WEAPON_BY_ID.msl_ballistic_4, quals = { siege_specialist: 5, precision_systems: 5 };
    const best = leadEffect(all(95), quals, w);
    expect(best.total).toBe(LEAD_LIMIT);
    expect(best.restMs).toBe(Math.round(COMMANDER_LOCK_MS * 0.85));
    expect(leadEffect(all(40), {}, null)).toMatchObject({ total: 0, restMs: COMMANDER_LOCK_MS });
  });
  it("lets an officer use only a weapon they are trained for, and never a defensive battery", () => {
    expect(weaponProblem(all(44), WEAPON_BY_ID.msl_ballistic_1)).toMatch(/45/);
    expect(weaponProblem(all(45), WEAPON_BY_ID.msl_ballistic_1)).toBeNull();
    expect(leadEffect(all(44), { precision_systems: 5 }, WEAPON_BY_ID.msl_ballistic_1).fromWeapon).toBe(0);
    const battery = Object.values(WEAPON_BY_ID).find((w) => w.category === "anti_air" || (w.category as string).includes("anti"));
    if (battery) expect(weaponProblem(all(95), battery)).toMatch(/defensive/);
  });
  it("explains every refusal", () => {
    const place: PostPlace = { owned: true, parcelId: "p", plotId: 1, biome: "plains", buildings: { mine: 1 }, underAttack: false, subplots: [{ id: "s", subIndex: 0, underAttack: true }] };
    const o = { name: "Vale", rank: 0, training: null, restingUntil: null, posts: [] };
    expect(postProblem(o, "mine", place, 0)).toBeNull();
    expect(postProblem(o, "farm", place, 0)).toMatch(/stands here/);
    expect(postProblem(o, "territory", place, 0)).toMatch(/Captain/);
    expect(postProblem(o, "garrison", place, 0, "s")).toMatch(/under attack/);
    expect(postProblem(o, "garrison", place, 0, "x")).toMatch(/do not own/);
    expect(postProblem(o, "mine", undefined, 0)).toMatch(/do not hold/);
    expect(postProblem(o, "mine", { ...place, owned: false }, 0)).toMatch(/do not hold/);
    expect(postProblem({ ...o, training: { course: "gunnery", startedAt: 0, endsAt: 9 } }, "mine", place, 0)).toMatch(/Academy/);
    expect(postProblem({ ...o, restingUntil: 9 }, "mine", place, 0)).toMatch(/resting/);
    const held = { key: "territory:a", duty: "territory" as const, parcelId: "a", plotId: 2, subParcelId: null, subIndex: null, since: 0, effect: dutyEffect(all(40), {}, "territory") };
    expect(postProblem({ ...o, rank: 2, posts: [held] }, "territory", place, 0)).toMatch(/can command 1/);
    expect(postProblem({ ...o, rank: 4, posts: [held] }, "territory", place, 0)).toBeNull();
    expect(postProblem({ ...o, rank: 4, posts: [held] }, "mine", place, 0)).toMatch(/already has a post/);
  });
});

describe("production with and without a crew", () => {
  const terrain = terrainOf("mountain", 80), full = { headquarters: 2, mine: 2, power_plant: 2, farm: 1, warehouse: 1, research_facility: 1 };
  const base: BaseState = { buildings: full, construction: null, stock: emptyStock(), accruedAt: 0, rewardProgress: 0 };
  it("is exactly today's result when nobody is posted", () => {
    for (const crew of [undefined, null, {} as Crew]) {
      expect(ratesPerMinute(full, { ...terrain, crew })).toEqual(ratesPerMinute(full, terrain));
      expect(settle(base, { ...terrain, crew }, 600_000)).toEqual(settle(base, terrain, 600_000));
      expect(capacityOf(full, crew)).toBe(capacityOf(full));
      expect(powerOf(full, crew)).toEqual(powerOf(full));
      expect(buildSeconds("mine", 2, crew)).toBe(buildSeconds("mine", 2));
    }
  });
  it("raises only what the post is about, by exactly the stated part", () => {
    const plain = ratesPerMinute(full, terrain), more = ratesPerMinute(full, { ...terrain, crew: { make: { iron: 800 } } });
    expect(more.iron).toBeCloseTo(plain.iron * 1.08, 9);
    expect({ ...more, iron: 0 }).toEqual({ ...plain, iron: 0 });
    expect(buildSeconds("mine", 3, { build: 1000 })).toBe(216);
    expect(capacityOf(full, { storage: 1000 })).toBe(Math.floor(capacityOf(full) * 1.1));
  });
  it("never takes stored goods away when the quartermaster leaves", () => {
    const over = { ...base, stock: { ...emptyStock(), iron: capacityOf(full) + 50 } };
    expect(settle(over, terrain, 60_000).stock.iron).toBe(capacityOf(full) + 50);
  });
});

describe("a career without a single battle", () => {
  // Owner, 2026-12-29: an industrial or scientific officer must never need an attack to be promoted.
  const none = { led: 0, won: 0 }, HOUR = 60;
  const career = (hours: number, posts: Duty[], leadership: number) => {
    const service = Object.fromEntries(posts.map((d) => [d, (hours / posts.length) * HOUR])), courses = { leadership };
    return { xp: xpOf({ service, battles: none, courses }), quals: earnedQuals({ service, battles: none, courses }), courses };
  };

  it("reaches every rank up to General from posts and courses alone", () => {
    const posts: Duty[] = ["mine", "farm", "power_plant", "warehouse", "research_facility"];
    for (const r of RANKS.slice(1)) {
      const o = career(2500, posts, r.leadership);
      expect(promotionOf({ ...o, rank: r.id - 1 }), r.name).toMatchObject({ next: { id: r.id }, ready: true });
    }
  });

  it("asks for nothing that only an attack can give", () => {
    for (const r of RANKS.slice(1)) for (const q of promotionOf({ rank: r.id - 1, xp: 0, quals: {}, courses: {} }).requirements) expect(q.label).not.toMatch(/attack|battle|won|led\b/i);
  });

  it("earns in a day of service what a day of attacks brings, within a factor of two", () => {
    const day = xpOf({ service: { farm: 24 * HOUR }, battles: none, courses: {} }), war = xpOf({ service: {}, battles: { led: 2, won: 1 }, courses: {} });
    expect(day / war).toBeGreaterThan(0.5);
    expect(day / war).toBeLessThan(2);
  });
});
