/** What the officer screens say, worked out from the shared rules. No figure is made up here. */
import {
  ATTRIBUTES, DUTIES, ATTRIBUTE_INFO, HIGH_RATING, MAX_HIGH, SPECIALISATIONS, SPECIALIST_AT, allocationProblem, dutyEffect, overallOf, pointsSpent, postProblem, ratingsOf, rankOf, specialisationOf, startRatings,
  type Allocation, type Attribute, type Duty, type Effect, type OfficerCareer, type OfficerRoster, type PostPlace, type Ratings,
} from "@shared/officers";

import { BUILDING_TYPES, type BuildingType } from "@shared/territory";

/** While no specialisation shows yet: the closest one, following what the player is raising. */
export function nearestSpecialisation(next: Ratings, now: Ratings): string {
  const score = (s: (typeof SPECIALISATIONS)[number]) => next[s.primary] * 0.6 + next[s.secondary] * 0.4 + (next[s.primary] - now[s.primary]) * 3;
  const s = [...SPECIALISATIONS].sort((a, b) => score(b) - score(a))[0], more = SPECIALIST_AT - next[s.primary];
  return `Closest: ${s.name}, at ${SPECIALIST_AT} in ${ATTRIBUTE_INFO[s.primary].name} (${more} more).`;
}

export const pct = (bp: number) => `${(bp / 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
export function effectText(e: Pick<Effect, "duty" | "total" | "defense">): string {
  const parts = [];
  if (e.duty !== "garrison") parts.push(e.duty === "headquarters" ? `Construction ${pct(e.total)} faster` : `+${pct(e.total)} ${DUTIES[e.duty].what}`);
  if (e.defense) parts.push("+1 defence level");
  return parts.join(", ") || "Nothing yet: defence must reach 60";
}

export type Availability = "free" | "posted" | "training" | "resting";
export function availabilityOf(o: OfficerCareer, now: number): { state: Availability; label: string } {
  if (o.restingUntil && o.restingUntil > now) return { state: "resting", label: "Resting after an attack" };
  if (o.training && o.training.endsAt > now) return { state: "training", label: "At the Academy" };
  if (o.posts.length) return { state: "posted", label: o.posts.length > 1 ? `${DUTIES[o.posts[0].duty].title}, ${o.posts.length} territories` : `${DUTIES[o.posts[0].duty].title}, plot #${o.posts[0].plotId}` };
  return { state: "free", label: "Free" };
}

/**
 * Move one attribute to `rating`, as far as points, rank and the two-exceptional limit allow. Never below what is confirmed.
 * A slider dragged too far stops where the officer really could be.
 */
export function moveTo(draft: Allocation, a: Attribute, rating: number, limit: { tier: OfficerCareer["tier"]; from: Allocation; points: number; cap: number }): Allocation {
  const start = startRatings(limit.tier), base = { ...draft, [a]: limit.from[a] ?? 0 };
  let best = base;
  for (let n = (limit.from[a] ?? 0) + 1; start[a] + n <= Math.min(rating, limit.cap); n++) {
    const next = { ...base, [a]: n }, r = ratingsOf(limit.tier, next);
    if (pointsSpent(limit.tier, next) > limit.points || ATTRIBUTES.filter((x) => r[x] > HIGH_RATING).length > MAX_HIGH) break;
    best = next;
  }
  return Object.fromEntries(Object.entries(best).filter(([, n]) => n)) as Allocation;
}

export const sameBuild = (x: Allocation, y: Allocation) => ATTRIBUTES.every((a) => (x[a] ?? 0) === (y[a] ?? 0));
export const buildProblem = (o: OfficerCareer, to: Allocation) => allocationProblem({ tier: o.tier, rank: o.rank, xp: o.xp, from: o.allocation, to });
/** A build seen as a whole, for the builder and for comparing two. */
export function describeBuild(o: Pick<OfficerCareer, "tier" | "quals">, allocation: Allocation) {
  const ratings = ratingsOf(o.tier, allocation), s = specialisationOf(ratings);
  return { ratings, overall: overallOf(ratings), ...s, effects: (Object.keys(DUTIES) as Duty[]).map((d) => dutyEffect(ratings, o.quals, d)) };
}

export interface Candidate { officer: OfficerCareer; effect: Effect; problem: string | null; here: boolean; label: string; state: Availability }
export type SortKey = "suitability" | "rank" | "overall" | "specialisation" | "availability";
export function candidatesFor(roster: OfficerRoster, duty: Duty, place: PostPlace, subParcelId: string | null, now: number, sort: SortKey): Candidate[] {
  const list = roster.officers.map((officer) => ({
    officer, effect: dutyEffect(officer.ratings, officer.quals, duty), problem: postProblem(officer, duty, place, now, subParcelId),
    here: officer.posts.some((p) => p.duty === duty && (duty === "garrison" ? p.subParcelId === subParcelId : p.parcelId === place.parcelId)), ...availabilityOf(officer, now),
  }));
  const name = (c: Candidate) => specialisationOf(c.officer.ratings).primary?.name ?? "~";
  const by: Record<SortKey, (a: Candidate, b: Candidate) => number> = {
    suitability: (a, b) => Number(!!a.problem) - Number(!!b.problem) || b.effect.total + b.effect.defense * 100 - a.effect.total - a.effect.defense * 100,
    rank: (a, b) => b.officer.rank - a.officer.rank, overall: (a, b) => b.officer.overall - a.officer.overall,
    specialisation: (a, b) => name(a).localeCompare(name(b)), availability: (a, b) => Number(a.state !== "free") - Number(b.state !== "free"),
  };
  return list.sort((a, b) => by[sort](a, b) || by.suitability(a, b));
}

/** Every post of one territory, held or open. A building that does not stand yet has no post. */
export function postsOf(roster: OfficerRoster, place: PostPlace) {
  const holder = (duty: Duty, sub: string | null) => roster.officers.find((o) => o.posts.some((p) => p.duty === duty && (sub ? p.subParcelId === sub : p.parcelId === place.parcelId && !p.subParcelId))) ?? null;
  return [
    ...(place.owned ? (["territory", "headquarters", "mine", "farm", "power_plant", "warehouse", "research_facility"] as Duty[]).filter((d) => d === "territory" || (place.buildings as Record<string, number>)[d]) : []).map((duty) => ({ duty, sub: null as string | null, label: DUTIES[duty].place, holder: holder(duty, null) })),
    ...place.subplots.map((s) => ({ duty: "garrison" as Duty, sub: s.id, label: `Subplot ${s.subIndex + 1}`, holder: holder("garrison", s.id) })),
  ];
}
export const rankName = (o: Pick<OfficerCareer, "rank">) => rankOf(o.rank).name;

/** Where an officer is found: in their own building, or at the headquarters when they hold the whole territory. */
export const postBuilding = (duty: Duty): BuildingType => (BUILDING_TYPES as readonly string[]).includes(duty) ? (duty as BuildingType) : "headquarters";
