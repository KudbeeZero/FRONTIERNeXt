import { describe, expect, it } from "vitest";
import { crewOf, dutyEffect, overallOf, pointsSpent, ratingsOf, type Allocation, type OfficerCareer, type OfficerRoster, type PostPlace } from "@shared/officers";
import { buildProblem, candidatesFor, describeBuild, effectText, moveTo, nearestSpecialisation, postsOf, sameBuild } from "./officerCareer";

const career = (over: Partial<OfficerCareer> = {}): OfficerCareer => {
  const tier = over.tier ?? "sentinel", allocation = over.allocation ?? {}, ratings = ratingsOf(tier, allocation);
  return { id: "o1", name: "Vale", tier, attackBonus: 10, rank: 1, xp: 1000, points: { earned: 52, spent: pointsSpent(tier, allocation) }, allocation, ratings, overall: overallOf(ratings), potential: 90, quals: {}, earned: {}, service: {}, battles: { led: 0, won: 0 }, courses: {}, training: null, weapon: null, restingUntil: null, posts: [], version: 1, ...over };
};
const place = (over: Partial<PostPlace> = {}): PostPlace => ({ owned: true, parcelId: "p1", plotId: 7, biome: "plains", buildings: { headquarters: 1, mine: 2 }, underAttack: false, subplots: [{ id: "s1", subIndex: 4, underAttack: false }], ...over });
const roster = (officers: OfficerCareer[], places = [place()]): OfficerRoster => ({ enabled: true, effects: true, now: 0, officers, places, weapons: [] });

describe("the builder", () => {
  it("names the closest specialisation, and follows the attribute the player is raising", () => {
    const now = ratingsOf("sentinel", {});
    expect(nearestSpecialisation(now, now)).toBe("Closest: Fortress Commander, at 55 in Defense (3 more).");
    expect(nearestSpecialisation(ratingsOf("sentinel", { production: 8 }), now)).toMatch(/in Production \(7 more\)/);
  });
  const o = career({ allocation: { production: 5 } }), limit = { tier: o.tier, from: o.allocation, points: 52, cap: 64 };
  it("stops a slider where the officer really could be, and nowhere below what is confirmed", () => {
    expect(moveTo(o.allocation, "production", 100, limit).production).toBe(24);
    expect(moveTo(o.allocation, "production", 0, limit).production).toBe(5);
    expect(moveTo(o.allocation, "production", 100, { ...limit, points: 9 }).production).toBe(9);
    expect(moveTo({ production: 5, research: 4 }, "research", 40, limit)).toEqual({ production: 5 });
  });
  it("offers only builds the server would accept", () => {
    let draft: Allocation = o.allocation;
    for (const a of ["production", "logistics", "defense", "weapons", "command"] as const) draft = moveTo(draft, a, 100, limit);
    expect(buildProblem(o, draft)).toBeNull();
    expect(pointsSpent(o.tier, draft)).toBeLessThanOrEqual(52);
  });
  it("shows a third exceptional attribute as impossible", () => {
    const rich = { tier: "sentinel" as const, from: {}, points: 160, cap: 95 };
    let d: Allocation = {};
    for (const a of ["defense", "command", "engineering"] as const) d = moveTo(d, a, 82, rich);
    expect(Object.values(ratingsOf("sentinel", d)).filter((n) => n > 80)).toHaveLength(2);
  });
  it("names the new specialisation as soon as the ratings say so", () => {
    expect(describeBuild(o, {}).primary).toBeNull();
    expect(describeBuild(o, { research: 20 }).primary?.id).toBe("research_director");
    expect(sameBuild({ research: 0 }, {})).toBe(true);
  });
});

describe("posts", () => {
  it("lists what stands, and only subplots where the land is someone else's", () => {
    expect(postsOf(roster([]), place()).map((p) => p.duty)).toEqual(["territory", "headquarters", "mine", "garrison"]);
    expect(postsOf(roster([]), place({ owned: false, buildings: {} })).map((p) => p.duty)).toEqual(["garrison"]);
  });
  it("puts who can come and does most first, and says why the others cannot", () => {
    const good = career({ id: "good", allocation: { production: 20 } }), weak = career({ id: "weak" }), busy = career({ id: "busy", allocation: { production: 24 }, training: { course: "gunnery", startedAt: 0, endsAt: 99 } });
    const list = candidatesFor(roster([weak, busy, good]), "mine", place(), null, 1, "suitability");
    expect(list.map((c) => c.officer.id)).toEqual(["good", "weak", "busy"]);
    expect(list[2].problem).toMatch(/Academy/);
    expect(list[0].effect).toEqual(dutyEffect(good.ratings, {}, "mine"));
  });
  it("states exactly what the base will apply", () => {
    const e = dutyEffect(ratingsOf("sentinel", { production: 20 }), {}, "mine");
    expect(effectText(e)).toBe(`+${(crewOf([e])!.make!.iron! / 100).toFixed(1)}% iron and crystal`);
  });
});
