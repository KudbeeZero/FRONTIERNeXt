/**
 * Officer careers: ranks, attributes, specialisations, posts, courses, qualifications and what they change.
 *
 * EXPERIMENTAL (OFFICER_EVOLUTION, off by default). Every number a player sees and every number the server applies comes
 * from here, so the preview and the result cannot differ. Pure: no clock, no randomness, no I/O. The server never takes a
 * rating from a client; it takes only the player's choices and works the ratings out again.
 *
 * What this builds on, and does not replace:
 *  - an officer IS the existing CommanderAvatar in players.commanders (identity, tier, attack bonus, rest after an attack);
 *  - the ten Genesis traits stay a personality without any game effect, as players have been told (shared/doctrines.ts);
 *  - weapons are the ones the player already owns (shared/weapons).
 */
import { COMMANDER_LOCK_MS, type CommanderTier } from "./schema";
import { BUILDING_INFO, TERRITORY_RESOURCES, type BuildingType, type Crew, type TerritoryResource } from "./territory";
import { OFFENSIVE_CATEGORIES, type WeaponSpec } from "./weapons/types";

// ── Attributes ───────────────────────────────────────────────────────────────

export const ATTRIBUTES = ["command", "offense", "defense", "tactics", "intelligence", "engineering", "logistics", "production", "research", "weapons", "resilience"] as const;
export type Attribute = (typeof ATTRIBUTES)[number];
export type Ratings = Record<Attribute, number>;
/** Points the player has put in, per attribute, as rating steps. */
export type Allocation = Partial<Ratings>;

/** What each attribute does. Loyalty is not here: no rule of the game would use it. */
export const ATTRIBUTE_INFO: Record<Attribute, { name: string; use: string }> = {
  command: { name: "Command", use: "Leads a whole territory" },
  offense: { name: "Offense", use: "Adds power to attacks this officer leads" },
  defense: { name: "Defense", use: "Strengthens a territory or subplot they hold" },
  tactics: { name: "Tactics", use: "Supports attacks and garrisons" },
  intelligence: { name: "Intelligence", use: "Supports research" },
  engineering: { name: "Engineering", use: "Power plants and faster construction" },
  logistics: { name: "Logistics", use: "Warehouses and construction supply" },
  production: { name: "Production", use: "Mines and farms" },
  research: { name: "Research", use: "Research facilities" },
  weapons: { name: "Weapon proficiency", use: "Which weapons they can carry, and how well" },
  resilience: { name: "Resilience", use: "Shorter rest after leading an attack" },
};

export const BASE_RATING = 40;
/** The three things a tier is naturally better at. The tier's own attack bonus is unchanged. */
const TIER_START: Record<CommanderTier, Allocation> = {
  sentinel: { defense: 12, command: 10, engineering: 8 },
  phantom: { tactics: 12, intelligence: 12, research: 6 },
  reaper: { offense: 14, weapons: 10, resilience: 6 },
};
export const HIGH_RATING = 80;
/** No officer is exceptional at everything: at most two attributes above HIGH_RATING. */
export const MAX_HIGH = 2;

export function startRatings(tier: CommanderTier): Ratings {
  return Object.fromEntries(ATTRIBUTES.map((a) => [a, BASE_RATING + (TIER_START[tier]?.[a] ?? 0)])) as Ratings;
}

export function ratingsOf(tier: CommanderTier, allocation: Allocation): Ratings {
  const r = startRatings(tier);
  for (const a of ATTRIBUTES) r[a] += allocation[a] ?? 0;
  return r;
}

/** Points for the step from `rating` to the next: the higher, the dearer. */
export const stepCost = (rating: number) => (rating < 60 ? 1 : rating < 75 ? 2 : 3);

export function pointsSpent(tier: CommanderTier, allocation: Allocation): number {
  const start = startRatings(tier);
  let sum = 0;
  for (const a of ATTRIBUTES) for (let i = 0; i < (allocation[a] ?? 0); i++) sum += stepCost(start[a] + i);
  return sum;
}

/** Enough to bring any one attribute from 40 to SPECIALIST_AT: every officer can become any specialist from the first day. */
export const START_POINTS = 15;
export const XP_PER_POINT = 25;
export const MAX_POINTS = 160;
export const pointsEarned = (xp: number) => Math.min(MAX_POINTS, START_POINTS + Math.floor(Math.max(0, xp) / XP_PER_POINT));

// ── Ranks ────────────────────────────────────────────────────────────────────

export interface RankInfo {
  id: number;
  name: string;
  short: string;
  /** What the rank is for, in one line. */
  duty: string;
  xp: number;
  /** Qualifications held (any level), the highest level needed among them, and finished leadership courses. */
  quals: number;
  level: number;
  leadership: number;
  /** No attribute can be trained above this at this rank. */
  cap: number;
  /** Territories this officer can command at the same time. */
  territories: number;
}

const rank = (id: number, name: string, short: string, duty: string, xp: number, quals: number, level: number, leadership: number, cap: number, territories: number): RankInfo =>
  ({ id, name, short, duty, xp, quals, level, leadership, cap, territories });
export const RANKS: readonly RankInfo[] = [
  rank(0, "Second Lieutenant", "2LT", "Runs a mine, farm or warehouse, or holds a subplot", 0, 0, 0, 0, 60, 0),
  rank(1, "First Lieutenant", "1LT", "Runs any building", 100, 0, 0, 0, 64, 0),
  rank(2, "Captain", "CPT", "Commands a whole territory", 300, 1, 1, 1, 70, 1),
  rank(3, "Major", "MAJ", "Commands a territory, with room to specialise", 600, 2, 1, 1, 75, 1),
  rank(4, "Lieutenant Colonel", "LTC", "Commands two territories", 1000, 2, 2, 2, 80, 2),
  rank(5, "Colonel", "COL", "Commands three territories", 1600, 3, 3, 2, 84, 3),
  rank(6, "Brigadier General", "BG", "Commands a district of four territories", 2400, 3, 3, 3, 88, 4),
  rank(7, "Major General", "MG", "Commands five territories", 3400, 4, 4, 3, 91, 5),
  rank(8, "Lieutenant General", "LTG", "Commands six territories", 4600, 4, 4, 4, 93, 6),
  rank(9, "General", "GEN", "Commands eight territories", 6000, 5, 5, 4, 95, 8),
];
export const rankOf = (id: number): RankInfo => RANKS[Math.max(0, Math.min(RANKS.length - 1, id))];

export interface Requirement { label: string; have: number; need: number; met: boolean }
export function promotionOf(o: { rank: number; xp: number; quals: QualLevels; courses: CourseCounts }): { next: RankInfo | null; requirements: Requirement[]; ready: boolean } {
  const next = RANKS[o.rank + 1] ?? null;
  if (!next) return { next: null, requirements: [], ready: false };
  const held = Object.values(o.quals).filter((n) => (n ?? 0) > 0), top = Math.max(0, ...held.map((n) => n ?? 0));
  const list: [string, number, number][] = [["Experience", o.xp, next.xp], ["Qualifications held", held.length, next.quals]];
  if (next.level > 1) list.push([`Best qualification at ${MASTERY[next.level]} or higher`, top, next.level]);
  if (next.leadership) list.push(["Leadership courses finished", o.courses.leadership ?? 0, next.leadership]);
  const requirements = list.filter(([, , need]) => need > 0).map(([label, have, need]) => ({ label, have, need, met: have >= need }));
  return { next, requirements, ready: requirements.every((r) => r.met) };
}

// ── Building a career: checking a proposal ───────────────────────────────────

/** Why this allocation cannot be confirmed, or null. `from` is what is already confirmed: points are never taken back here. */
export function allocationProblem(input: { tier: CommanderTier; rank: number; xp: number; from: Allocation; to: Allocation }): string | null {
  const { tier, from, to } = input;
  const cap = rankOf(input.rank).cap;
  const ratings = ratingsOf(tier, to);
  for (const k of Object.keys(to)) if (!(ATTRIBUTES as readonly string[]).includes(k)) return "Unknown attribute";
  for (const a of ATTRIBUTES) {
    const n = to[a] ?? 0;
    if (!Number.isInteger(n) || n < 0 || n > 60) return `${ATTRIBUTE_INFO[a].name}: not a valid number of steps`;
    if (n < (from[a] ?? 0)) return `${ATTRIBUTE_INFO[a].name}: confirmed training is only undone by the Reassessment course`;
    if (n > 0 && ratings[a] > cap) return `${ATTRIBUTE_INFO[a].name}: a ${rankOf(input.rank).name} can train to ${cap} at most`;
  }
  const high = ATTRIBUTES.filter((a) => ratings[a] > HIGH_RATING);
  if (high.length > MAX_HIGH) return `At most ${MAX_HIGH} attributes can go above ${HIGH_RATING}`;
  const spent = pointsSpent(tier, to), have = pointsEarned(input.xp);
  if (spent > have) return `That needs ${spent} points and ${have} have been earned`;
  return null;
}

// ── Specialisations: worked out from the ratings, never chosen or stored ──────

export interface Specialisation { id: string; name: string; line: string; primary: Attribute; secondary: Attribute }
const spec = (id: string, name: string, primary: Attribute, secondary: Attribute, line: string): Specialisation => ({ id, name, line, primary, secondary });
export const SPECIALISATIONS: readonly Specialisation[] = [
  spec("planetary_governor", "Planetary Governor", "command", "production", "Runs whole territories and keeps them producing."),
  spec("strategist", "Strategist", "command", "tactics", "Plans first. At home at the head of a territory."),
  spec("fortress_commander", "Fortress Commander", "defense", "command", "Holds what you own."),
  spec("guardian", "Guardian", "defense", "tactics", "Garrisons borders and subplots."),
  spec("warlord", "Warlord", "offense", "command", "Leads from the front."),
  spec("expeditionary_officer", "Expeditionary Officer", "offense", "resilience", "Attacks, recovers and attacks again."),
  spec("heavy_weapons_commander", "Heavy Weapons Commander", "weapons", "offense", "Carries the heaviest weapons, and uses them well."),
  spec("tactical_engineer", "Tactical Engineer", "engineering", "tactics", "Builds quickly, and builds to hold."),
  spec("energy_specialist", "Energy Specialist", "engineering", "production", "Gets the most out of a power plant."),
  spec("industrial_strategist", "Industrial Strategist", "production", "logistics", "Mines, farms and the way to storage."),
  spec("agronomist", "Agronomist", "production", "research", "Turns knowledge into harvests."),
  spec("logistics_commander", "Logistics Commander", "logistics", "engineering", "Keeps storage deep and sites supplied."),
  spec("research_director", "Research Director", "research", "intelligence", "Runs a research facility."),
  spec("intelligence_specialist", "Intelligence Specialist", "intelligence", "tactics", "Reads the field before anyone else."),
];
export const SPECIALIST_AT = 55;

/** Best match first; a second one only when it rests on another main attribute. Null until something stands out. */
export function specialisationOf(r: Ratings): { primary: Specialisation | null; secondary: Specialisation | null } {
  const score = (s: Specialisation) => r[s.primary] * 0.6 + r[s.secondary] * 0.4;
  const fits = SPECIALISATIONS.filter((s) => r[s.primary] >= SPECIALIST_AT).sort((a, b) => score(b) - score(a));
  const primary = fits[0] ?? null;
  return { primary, secondary: fits.find((s) => s.primary !== primary?.primary) ?? null };
}

/** The mean of the four best ratings: a miner is worth as much as a gunner. */
export function overallOf(r: Ratings): number {
  return Math.round(Object.values(r).sort((a, b) => b - a).slice(0, 4).reduce((s, n) => s + n, 0) / 4);
}

/** Spends points the way the specialisation asks: main attribute first, its support next, then what comes cheapest. */
export function recommend(input: { tier: CommanderTier; from: Allocation; points: number; cap: number; focus: Specialisation }): Allocation {
  const to: Allocation = { ...input.from };
  let left = input.points - pointsSpent(input.tier, to);
  const rest = ATTRIBUTES.filter((a) => a !== input.focus.primary && a !== input.focus.secondary);
  const raise = (a: Attribute, until: number) => {
    for (;;) {
      const r = ratingsOf(input.tier, to), cost = stepCost(r[a]);
      const crowded = r[a] === HIGH_RATING && ATTRIBUTES.filter((x) => r[x] > HIGH_RATING).length >= MAX_HIGH;
      if (r[a] >= Math.min(until, input.cap) || cost > left || crowded) return;
      to[a] = (to[a] ?? 0) + 1;
      left -= cost;
    }
  };
  raise(input.focus.primary, 75); raise(input.focus.secondary, 60);
  raise(input.focus.primary, 95); raise(input.focus.secondary, 95);
  const start = startRatings(input.tier);
  for (const a of [...rest].sort((x, y) => start[y] - start[x])) raise(a, 60);
  for (const a of ATTRIBUTES) if (!to[a]) delete to[a];
  return to;
}

/** The overall rating this officer would reach with every point a career can earn, continuing in their present direction. */
export function potentialOf(tier: CommanderTier, allocation: Allocation): number {
  const now = ratingsOf(tier, allocation);
  const focus = specialisationOf(now).primary ?? SPECIALISATIONS.reduce((a, b) => (now[b.primary] * 0.6 + now[b.secondary] * 0.4 > now[a.primary] * 0.6 + now[a.secondary] * 0.4 ? b : a));
  return Math.max(overallOf(now), overallOf(ratingsOf(tier, recommend({ tier, from: allocation, points: MAX_POINTS, cap: 95, focus }))));
}

// ── Qualifications ───────────────────────────────────────────────────────────

export const MASTERY = ["None", "Qualified", "Specialist", "Expert", "Master", "Legendary"] as const;
export type Duty = BuildingType | "territory" | "garrison";
/** Minutes served, per kind of post. */
export type Service = Partial<Record<Duty, number>>;
export type QualId = "iron_commander" | "harvest_master" | "power_architect" | "supply_chain" | "research_pioneer" | "master_engineer" | "planetary_governor" | "fortress_architect" | "rapid_deployment" | "siege_specialist" | "precision_systems";
export type QualLevels = Partial<Record<QualId, number>>;
export interface BattleRecord { led: number; won: number }

interface QualInfo { id: QualId; name: string; earned: string; unit: string; steps: readonly number[]; of: (s: { service: Service; battles: BattleRecord; courses: CourseCounts }) => number; effect: string }
/** Extra effect per mastery level, in hundredths of a percent. */
export const QUAL_BP = 40;
const HOURS = [1, 8, 40, 150, 500] as const;
const duty = (id: QualId, name: string, d: Duty, where: string): QualInfo => ({ id, name, earned: `Serve ${where}`, unit: "hours", steps: HOURS, of: (s) => Math.floor(((s.service[d] ?? 0) / 60) * 10) / 10, effect: d === "garrison" ? "Counts for promotion" : `Up to +${QUAL_BP * 5 / 100}% on top in that post` });
export const QUALIFICATIONS: readonly QualInfo[] = [
  duty("iron_commander", "Iron Commander", "mine", "at a mine"),
  duty("harvest_master", "Harvest Master", "farm", "at a farm"),
  duty("power_architect", "Power Architect", "power_plant", "at a power plant"),
  duty("supply_chain", "Supply Chain Expert", "warehouse", "at a warehouse"),
  duty("research_pioneer", "Research Pioneer", "research_facility", "at a research facility"),
  duty("master_engineer", "Master Engineer", "headquarters", "as construction chief in a Headquarters"),
  duty("planetary_governor", "Planetary Governor", "territory", "as commander of a territory"),
  duty("fortress_architect", "Fortress Architect", "garrison", "in a subplot garrison"),
  { id: "rapid_deployment", name: "Rapid Deployment", earned: "Lead attacks on territories", unit: "attacks led", steps: [2, 8, 25, 60, 150], of: (s) => s.battles.led, effect: "Counts for promotion" },
  { id: "siege_specialist", name: "Siege Specialist", earned: "Win attacks on territories", unit: "attacks won", steps: [1, 5, 15, 40, 100], of: (s) => s.battles.won, effect: "Up to +2 attack power" },
  { id: "precision_systems", name: "Precision Systems", earned: "Finish Gunnery courses", unit: "courses", steps: [1, 2, 3, 4, 5], of: (s) => s.courses.gunnery ?? 0, effect: "Up to +2 attack power when carrying a weapon" },
];
const DUTY_QUAL: Record<Duty, QualId> = { mine: "iron_commander", farm: "harvest_master", power_plant: "power_architect", warehouse: "supply_chain", research_facility: "research_pioneer", headquarters: "master_engineer", territory: "planetary_governor", garrison: "fortress_architect" };

/** The mastery level a record has earned, 0 to 5. It takes effect only once awarded, so it can never change past production. */
export function earnedQuals(record: { service: Service; battles: BattleRecord; courses: CourseCounts }): QualLevels {
  const out: QualLevels = {};
  for (const q of QUALIFICATIONS) { const v = q.of(record), n = q.steps.filter((s) => v >= s).length; if (n) out[q.id] = n; }
  return out;
}

// ── Courses at the Academy ───────────────────────────────────────────────────

export type CourseId = "staff_studies" | "leadership" | "gunnery" | "reassessment";
export type CourseCounts = Partial<Record<CourseId, number>>;
export interface CourseInfo { id: CourseId; name: string; line: string; minutes: number; food: number; research: number; xp: readonly number[] }
export const COURSES: readonly CourseInfo[] = [
  { id: "staff_studies", name: "Staff Studies", line: "General experience. Each repeat teaches less.", minutes: 30, food: 40, research: 5, xp: [80, 60, 40, 20, 10] },
  { id: "leadership", name: "Leadership", line: "Needed for promotion to Captain and above.", minutes: 60, food: 60, research: 10, xp: [80, 60, 40, 20, 10] },
  { id: "gunnery", name: "Gunnery", line: "Earns the Precision Systems qualification.", minutes: 45, food: 50, research: 10, xp: [60, 45, 30, 15, 10] },
  { id: "reassessment", name: "Reassessment", line: "Gives every development point back, so the officer can be trained differently.", minutes: 60, food: 80, research: 20, xp: [0] },
];
export const courseOf = (id: string): CourseInfo | undefined => COURSES.find((c) => c.id === id);
export const courseXp = (c: CourseInfo, done: number) => c.xp[Math.min(done, c.xp.length - 1)];

// ── Experience ───────────────────────────────────────────────────────────────

export const XP_PER_HOUR_POSTED = 5;
export const XP_LED = 40;
export const XP_WON = 40;
/** From three things only: time served, attacks the server resolved, finished courses. */
export function xpOf(o: { service: Service; battles: BattleRecord; courses: CourseCounts }): number {
  const minutes = Object.values(o.service).reduce((s, n) => s + (n ?? 0), 0);
  let xp = Math.floor((minutes / 60) * XP_PER_HOUR_POSTED) + o.battles.led * XP_LED + o.battles.won * XP_WON;
  for (const c of COURSES) for (let i = 0; i < (o.courses[c.id] ?? 0); i++) xp += courseXp(c, i);
  return xp;
}

// ── Posts and what they change ───────────────────────────────────────────────

export interface DutyInfo { id: Duty; title: string; place: string; primary: Attribute; secondary: Attribute; minRank: number; /** Most the attributes can add, in hundredths of a percent. */ maxBp: number; what: string }
const post = (id: Duty, title: string, place: string, primary: Attribute, secondary: Attribute, minRank: number, maxBp: number, what: string): DutyInfo => ({ id, title, place, primary, secondary, minRank, maxBp, what });
export const DUTIES: Record<Duty, DutyInfo> = {
  territory: post("territory", "Territory Commander", "Whole territory", "command", "defense", 2, 300, "all production"),
  headquarters: post("headquarters", "Construction Chief", BUILDING_INFO.headquarters.name, "engineering", "logistics", 1, 800, "faster construction"),
  mine: post("mine", "Mine Director", BUILDING_INFO.mine.name, "production", "engineering", 0, 800, "iron and crystal"),
  farm: post("farm", "Farm Director", BUILDING_INFO.farm.name, "production", "research", 0, 800, "food"),
  power_plant: post("power_plant", "Power Director", BUILDING_INFO.power_plant.name, "engineering", "production", 1, 800, "fuel and power supply"),
  warehouse: post("warehouse", "Quartermaster", BUILDING_INFO.warehouse.name, "logistics", "command", 0, 800, "storage"),
  research_facility: post("research_facility", "Research Director", BUILDING_INFO.research_facility.name, "research", "intelligence", 1, 800, "research"),
  garrison: post("garrison", "Garrison Officer", "Subplot", "defense", "tactics", 0, 0, "subplot defence"),
};
/** Nothing at 40 or below, everything at 95: main attribute 70%, supporting 30%. */
export const aptitude = (r: Ratings, primary: Attribute, secondary: Attribute) => Math.max(0, Math.min(1, (r[primary] * 0.7 + r[secondary] * 0.3 - BASE_RATING) / 55));
export const dutyAptitude = (r: Ratings, d: Duty) => aptitude(r, DUTIES[d].primary, DUTIES[d].secondary);
export const GARRISON_AT = 60;

export interface Effect {
  duty: Duty;
  /** Hundredths of a percent: from attributes, from the qualification, and what is applied. */
  fromAttributes: number;
  fromQualification: number;
  total: number;
  limit: number;
  /** Whole defence levels, at most one per officer. */
  defense: number;
}
export function dutyEffect(r: Ratings, quals: QualLevels, d: Duty): Effect {
  const info = DUTIES[d];
  const fromAttributes = Math.floor(dutyAptitude(r, d) * info.maxBp);
  const fromQualification = info.maxBp ? (quals[DUTY_QUAL[d]] ?? 0) * QUAL_BP : 0;
  const limit = info.maxBp ? info.maxBp + 5 * QUAL_BP : 0;
  return { duty: d, fromAttributes, fromQualification, limit, total: Math.min(limit, fromAttributes + fromQualification), defense: (d === "territory" || d === "garrison") && r.defense >= GARRISON_AT ? 1 : 0 };
}

const MAKES: Partial<Record<Duty, readonly TerritoryResource[]>> = { territory: TERRITORY_RESOURCES, mine: ["iron", "crystal"], farm: ["food"], power_plant: ["fuel"], research_facility: ["research"] };
/** Nothing on one territory can gain more than this from officers, whoever is posted there. */
export const CREW_LIMIT_BP = 1500;
/** The effect of everyone posted on one territory, as the base stores it. One officer per post, so nothing can stack twice. */
export function crewOf(effects: readonly Effect[]): Crew | null {
  const crew: Required<Omit<Crew, "make">> & { make: Partial<Record<TerritoryResource, number>> } = { make: {}, power: 0, storage: 0, build: 0, defense: 0 };
  const seen = new Set<Duty>();
  for (const e of effects) {
    if (e.duty === "garrison" || seen.has(e.duty)) continue;
    seen.add(e.duty);
    for (const r of MAKES[e.duty] ?? []) crew.make[r] = Math.min(CREW_LIMIT_BP, (crew.make[r] ?? 0) + e.total);
    if (e.duty === "power_plant") crew.power = e.total;
    if (e.duty === "warehouse") crew.storage = e.total;
    if (e.duty === "headquarters") crew.build = e.total;
    crew.defense = Math.min(1, crew.defense + e.defense);
  }
  return seen.size ? crew : null;
}

// ── Leading an attack ────────────────────────────────────────────────────────

export const LEAD_LIMIT = 10;
export const MAX_REST_CUT = 0.15;
/** The weapons rating a weapon asks for: 45, 55, 65, 75 by tier. */
export const weaponNeeds = (w: Pick<WeaponSpec, "tier">) => 35 + 10 * w.tier;
export function weaponProblem(r: Ratings, w: Pick<WeaponSpec, "tier" | "category">): string | null {
  if (!OFFENSIVE_CATEGORIES.includes(w.category)) return "A defensive battery protects a plot; an officer cannot carry it into an attack";
  return r.weapons >= weaponNeeds(w) ? null : `Needs weapon proficiency ${weaponNeeds(w)}; this officer has ${r.weapons}`;
}
export interface LeadEffect { fromAttributes: number; fromWeapon: number; fromQualifications: number; total: number; restMs: number }
/** Added to the officer's own attack bonus when they lead. A troop is worth 10, so the whole of it is worth one troop. */
export function leadEffect(r: Ratings, quals: QualLevels, weapon: Pick<WeaponSpec, "tier" | "category"> | null): LeadEffect {
  const usable = weapon && !weaponProblem(r, weapon) ? weapon : null;
  const fromAttributes = Math.round(aptitude(r, "offense", "tactics") * 5);
  const fromWeapon = usable ? Math.round(aptitude(r, "weapons", "offense") * 2) + (usable.tier >= 3 ? 1 : 0) : 0;
  const fromQualifications = Math.floor((quals.siege_specialist ?? 0) / 2) + (usable ? Math.floor((quals.precision_systems ?? 0) / 2) : 0);
  const cut = Math.max(0, Math.min(1, (r.resilience - BASE_RATING) / 55)) * MAX_REST_CUT;
  return { fromAttributes, fromWeapon, fromQualifications, total: Math.min(LEAD_LIMIT, fromAttributes + fromWeapon + fromQualifications), restMs: Math.round(COMMANDER_LOCK_MS * (1 - cut)) };
}

// ── What the server sends ────────────────────────────────────────────────────

export interface OfficerPost { key: string; duty: Duty; parcelId: string; plotId: number; subParcelId: string | null; subIndex: number | null; since: number; effect: Effect }
export interface OfficerCareer {
  id: string;
  name: string;
  tier: CommanderTier;
  attackBonus: number;
  rank: number;
  xp: number;
  points: { earned: number; spent: number };
  allocation: Allocation;
  ratings: Ratings;
  overall: number;
  potential: number;
  quals: QualLevels;
  /** Earned but not awarded yet. */
  earned: QualLevels;
  service: Service;
  battles: BattleRecord;
  courses: CourseCounts;
  training: { course: CourseId; startedAt: number; endsAt: number } | null;
  /** The player's own weapon this officer carries. */
  weapon: { id: string; specId: string } | null;
  restingUntil: number | null;
  posts: OfficerPost[];
  /** Counts up with every change; a confirmation names the version it was made from. */
  version: number;
}
/** `owned` is false for land where the player holds only a subplot. */
export interface PostPlace { owned: boolean; parcelId: string; plotId: number; biome: string; buildings: Partial<Record<BuildingType, number>>; underAttack: boolean; subplots: { id: string; subIndex: number; underAttack: boolean }[] }
export interface OfficerLogEntry { id: number; officerId: string; ts: number; kind: string; text: string }
export interface OfficerRoster {
  enabled: boolean;
  /** False: careers can be played, but posts and careers change nothing (the comparison mode). */
  effects: boolean;
  now: number;
  officers: OfficerCareer[];
  places: PostPlace[];
  /** The player's own weapons, which an officer can be issued. */
  weapons: { id: string; specId: string }[];
}

export const postKey = (duty: Duty, parcelId: string, subParcelId?: string | null) => (duty === "garrison" ? `subplot:${subParcelId}` : `${duty}:${parcelId}`);

/** Why this officer cannot take this post now, or null. The screen shows it; the server enforces it. */
export function postProblem(o: Pick<OfficerCareer, "name" | "rank" | "training" | "restingUntil" | "posts">, d: Duty, place: PostPlace | undefined, now: number, subParcelId?: string | null): string | null {
  const info = DUTIES[d], r = rankOf(o.rank);
  if (!place || (d !== "garrison" && !place.owned)) return "You do not hold this land";
  if (o.training && o.training.endsAt > now) return `${o.name} is at the Academy`;
  if (o.restingUntil && o.restingUntil > now) return `${o.name} is resting after an attack`;
  if (o.rank < info.minRank) return `Needs the rank of ${rankOf(info.minRank).name}`;
  if (d === "garrison") {
    const s = place.subplots.find((x) => x.id === subParcelId);
    if (!s) return "You do not own this subplot";
    if (s.underAttack) return "This subplot is under attack";
  } else if (place.underAttack) return "This territory is under attack";
  else if (d !== "territory" && !place.buildings[d]) return `No ${info.place} stands here yet`;
  const others = o.posts.filter((p) => p.key !== postKey(d, place.parcelId, subParcelId));
  if (d !== "territory") return others.length ? `${o.name} already has a post. Relieve them first` : null;
  if (others.some((p) => p.duty !== "territory")) return `${o.name} already has a post. Relieve them first`;
  return others.length >= r.territories ? `A ${r.name} can command ${r.territories} ${r.territories === 1 ? "territory" : "territories"}` : null;
}
