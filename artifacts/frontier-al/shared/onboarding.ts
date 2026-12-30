/**
 * The first-game guide: which objective comes next, worked out from real game state wherever there is any.
 *
 * Objectives such as "build a Mine" are done when the server says the Mine exists. Reading steps have nothing
 * to check, so the player's own "Next" is stored as a mark. The guide never grants, spends or changes anything.
 */
import type { Archetype } from "./commanderGenesisCatalog";
import {
  BUILDING_INFO, BUILDING_TYPES, MAX_BUILDING_LEVEL, TERRITORY_RESOURCES, buildBlocker, costOf, describeCost, missingFor,
  type BuildingType, type TerritoryOverview, type TerritoryResource, type TerritoryView,
} from "./territory";

export const GUIDE_STEPS = [
  "explore", "claim", "base", "resources", "headquarters", "mine", "collect", "commander", "battle", "market", "next",
] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];

/** Steps the player finishes by reading or looking. The rest follow the game's own state. */
export const GUIDE_MARKS = ["explore", "base", "resources", "commander", "battle", "market", "next"] as const;
export type GuideMark = (typeof GUIDE_MARKS)[number];

/** "none": the guide was never opened for this player. */
export type GuideStatus = "none" | "active" | "paused" | "finished";

export interface GuideProgress { status: GuideStatus; marks: GuideMark[] }

// ── Storage: guide entries share the player's lesson-progress list, under their own prefix ──────────────────────

export const GUIDE_PREFIX = "guide:";
const STATUS_ENTRIES = ["active", "paused", "finished"] as const;
const isMark = (v: string): v is GuideMark => (GUIDE_MARKS as readonly string[]).includes(v);

export const isGuideEntry = (entry: string) => entry.startsWith(GUIDE_PREFIX);

export function readGuide(entries: readonly string[]): GuideProgress {
  const own = entries.filter(isGuideEntry).map((e) => e.slice(GUIDE_PREFIX.length));
  const status = STATUS_ENTRIES.find((s) => own.includes(`status=${s}`)) ?? "none";
  return { status, marks: GUIDE_MARKS.filter((m) => own.includes(m)) };
}

export type GuideChange = { mark: GuideMark } | { status: "active" | "paused" | "finished" } | { restart: true };

/** The whole progress list with one change applied. Lesson entries are never touched. */
export function applyGuideChange(entries: readonly string[], change: GuideChange): string[] {
  const lessons = entries.filter((e) => !isGuideEntry(e));
  let { marks, status } = readGuide(entries);
  if ("restart" in change) { marks = []; status = "active"; }
  else if ("status" in change) status = change.status;
  else {
    if (!marks.includes(change.mark)) marks = GUIDE_MARKS.filter((m) => m === change.mark || marks.includes(m));
    if (status === "none") status = "active";
  }
  return [...lessons, ...marks.map((m) => GUIDE_PREFIX + m), `${GUIDE_PREFIX}status=${status}`];
}

// ── What the guide knows about the player ─────────────────────────────────────────────────────────────────────────

export interface GuideFacts {
  overview: TerritoryOverview;
  marks: readonly GuideMark[];
  commanderNamed: boolean;
  /** The Commander has not loaded (or could not be). Then neither "named" nor "not named" is known. */
  commanderUnknown?: boolean;
  doctrine: Archetype | null;
  /** Battles fought, launched or received. */
  battles: number;
  /** Short lessons passed. */
  lessons?: number;
  /** Officers (optional) held. */
  officers?: number;
  /** Trades this player took part in. */
  trades?: number;
  attacksWon?: number;
  /** The side the player has joined. */
  faction?: string | null;
}

const levelOf = (t: TerritoryView, b: BuildingType) => t.base.buildings[b] ?? 0;
const built = (f: GuideFacts, b: BuildingType) => f.overview.territories.some((t) => levelOf(t, b) > 0);

export function stepDone(step: GuideStep, f: GuideFacts): boolean {
  switch (step) {
    case "explore": return f.marks.includes("explore") || f.overview.territories.length > 0;
    case "claim": return f.overview.territories.length > 0;
    case "headquarters": return built(f, "headquarters");
    case "mine": return built(f, "mine");
    case "collect": return f.overview.collections > 0;
    default: return f.marks.includes(step);
  }
}

export const doneCount = (f: GuideFacts) => GUIDE_STEPS.filter((s) => stepDone(s, f)).length;

/**
 * The first unfinished objective, or null when everything is done. Objectives the player put off are passed over;
 * the closing step comes once nothing else is left.
 */
export function nextStep(f: GuideFacts, putOff: readonly GuideStep[] = []): GuideStep | null {
  const open = GUIDE_STEPS.filter((s) => s !== "next" && !stepDone(s, f));
  return open.find((s) => !putOff.includes(s)) ?? (stepDone("next", f) ? null : "next");
}

/** Something useful to do while `step` waits for a timer: the first other objective that can be done now. */
export function meanwhile(step: GuideStep, f: GuideFacts): GuideStep | null {
  return GUIDE_STEPS.find((s) => s !== step && s !== "next" && stepState(s, f).kind === "ready") ?? null;
}

/** Someone who already plays. They are never put into the guide; Help still offers it. */
export function isEstablished(f: Pick<GuideFacts, "overview" | "battles">): boolean {
  const { territories, collections } = f.overview;
  return f.battles > 0 || collections > 0 || territories.length > 1 || territories.some((t) => BUILDING_TYPES.some((b) => levelOf(t, b) > 0));
}

// ── Whether an objective can be done right now, and if not, why ────────────────────────────────────────────────────

export type StepState =
  | { kind: "ready" }
  | { kind: "done" }
  /** Time has to pass. The player can carry on with something else. */
  | { kind: "waiting"; reason: string; until: number | null }
  /** Something else is needed first. */
  | { kind: "blocked"; reason: string };

/** Whether some base has `type` at `level`, or can start on it now, and if not, why. */
export function buildState(type: BuildingType, level: number, f: GuideFacts): StepState {
  const best = [...f.overview.territories].sort((a, b) => levelOf(b, type) - levelOf(a, type))[0];
  if (!best) return { kind: "blocked", reason: "You need a territory first." };
  if (levelOf(best, type) >= level) return { kind: "done" };
  const running = best.base.construction;
  if (running) {
    const name = BUILDING_INFO[running.type].name;
    return {
      kind: "waiting", until: running.completesAt,
      reason: running.type === type ? `Your ${name} is being built.` : `The ${name} is being built. A base builds one thing at a time.`,
    };
  }
  const blocker = buildBlocker(best.base, type);
  if (blocker) return { kind: "blocked", reason: `${blocker}.` };
  const missing = missingFor(costOf(type, levelOf(best, type) + 1), f.overview.inventory);
  if (!Object.keys(missing).length) return { kind: "ready" };
  // What waits in the base counts too: collecting is quicker than waiting.
  const short = TERRITORY_RESOURCES.filter((r) => missing[r]).map((r) => ({ gap: missing[r]! - Math.floor(best.base.stock[r]), rate: best.rates[r] }));
  if (short.every((s) => s.gap <= 0)) return { kind: "blocked", reason: `You need ${describeCost(missing)} more. It is waiting in your base: collect it.` };
  const minutes = short.every((s) => s.gap <= 0 || s.rate > 0) ? Math.ceil(Math.max(...short.map((s) => (s.gap > 0 ? s.gap / s.rate : 0)))) : null;
  return { kind: "blocked", reason: `You need ${describeCost(missing)} more${minutes ? `, about ${inWords(minutes)} of production` : ""}.` };
}
const inWords = (minutes: number): string => (minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 30) / 2} hours`);

export function stepState(step: GuideStep, f: GuideFacts): StepState {
  if (stepDone(step, f)) return { kind: "done" };
  const t = f.overview.territories[0];
  if (step === "claim") {
    return f.overview.starterAvailable
      ? { kind: "ready" }
      : { kind: "blocked", reason: "The free first plot is not available to this account. You can still choose a plot on the map and buy it." };
  }
  if (["base", "headquarters", "mine", "collect"].includes(step) && !t) {
    return { kind: "blocked", reason: "You need a territory first." };
  }
  if (step === "headquarters" || step === "mine") return buildState(step, 1, f);
  if (step === "collect") {
    if (f.overview.territories.some((x) => TERRITORY_RESOURCES.some((r) => x.base.stock[r] >= 1))) return { kind: "ready" };
    const producing = f.overview.territories.find((x) => TERRITORY_RESOURCES.some((r) => x.rates[r] > 0));
    if (!producing) return { kind: "blocked", reason: "Nothing here produces yet. Build a Mine first." };
    const minutes = Math.min(...TERRITORY_RESOURCES.filter((r) => producing.rates[r] > 0).map((r) => (1 - producing.base.stock[r]) / producing.rates[r]));
    return { kind: "waiting", until: f.overview.serverNow + Math.ceil(minutes * 60_000), reason: "Your Mine has started. The first unit is on its way." };
  }
  return { kind: "ready" };
}

// ── What each resource is for, read from the real building costs and output ────────────────────────────────────────

const SOURCE: Record<TerritoryResource, BuildingType> = {
  iron: "mine", crystal: "mine", fuel: "power_plant", food: "farm", research: "research_facility",
};

export function resourceGuide(): { resource: TerritoryResource; from: string; use: string }[] {
  return TERRITORY_RESOURCES.map((r) => {
    const first = BUILDING_TYPES.filter((b) => costOf(b, 1)[r]);
    const every = first.length === BUILDING_TYPES.length;
    const upgradesOnly = !first.length && BUILDING_TYPES.some((b) => costOf(b, 2)[r]);
    return {
      resource: r,
      from: BUILDING_INFO[SOURCE[r]].name,
      use: every ? "every building" : upgradesOnly ? "every upgrade" : first.map((b) => BUILDING_INFO[b].name).join(", "),
    };
  });
}

// ── After the guide: goals that fit where this player is now ───────────────────────────────────────────────────────

export type GoalAction = "base" | "map" | "commander" | "battle" | "market" | "lessons" | "faction";
export interface Goal { id: string; title: string; detail: string; action: GoalAction }

export function nextGoals(f: GuideFacts, max = 4): Goal[] {
  const t = f.overview.territories[0];
  const goals: Goal[] = [];
  if (!t) goals.push({ id: "land", title: "Get a territory", detail: "Everything else starts with land.", action: "map" });
  if (t && !["claim_starter", "done"].includes(f.overview.advice.code)) {
    goals.push({ id: "advice", title: f.overview.advice.title, detail: f.overview.advice.detail, action: "base" });
  }
  if (f.commanderUnknown) { /* say nothing about the Commander */ }
  else if (!f.commanderNamed) goals.push({ id: "name", title: "Name your Commander", detail: "Free. You need one to launch an attack.", action: "commander" });
  else if (!f.doctrine) goals.push({ id: "doctrine", title: "Choose a doctrine", detail: "Gives your Commander a portrait and a voice.", action: "commander" });
  if (t && !levelOf(t, "warehouse") && f.overview.advice.building !== "warehouse") {
    goals.push({ id: "storage", title: "Expand your storage", detail: "A Warehouse lets production run longer between visits.", action: "base" });
  }
  if (t && f.overview.territories.length < 2) goals.push({ id: "expand", title: "Scout the plots next door", detail: "Click a neighbour to see its biome, owner and price.", action: "map" });
  if (t && BUILDING_TYPES.every((b) => levelOf(t, b) >= MAX_BUILDING_LEVEL)) {
    goals.push({ id: "full", title: "Look for a second territory", detail: "This base is fully developed.", action: "map" });
  }
  goals.push({ id: "defence", title: "Check your defences", detail: "See who is attacking and what could threaten you.", action: "battle" });
  goals.push({ id: "lessons", title: "Take a short lesson", detail: "A few minutes each, any time you like.", action: "lessons" });
  return goals.slice(0, max);
}

// ── The campaign after the guide: chapters worked out from the same real state ─────────────────────────────────────

export interface Objective {
  id: string;
  title: string;
  detail: string;
  action: GoalAction;
  /** Never needed to finish a chapter: it costs ALGO, or it is a matter of taste. */
  optional?: boolean;
  state: StepState;
}
export interface Chapter { id: string; title: string; aim: string; objectives: Objective[]; complete: boolean }

const plain = (done: boolean): StepState => ({ kind: done ? "done" : "ready" });

/** Five chapters built only from things the game already does. Nothing here pays out: the progress is the point. */
export function campaign(f: GuideFacts): Chapter[] {
  const build = (type: BuildingType, level: number, title: string, detail: string): Objective =>
    ({ id: `${type}-${level}`, title, detail, action: "base", state: buildState(type, level, f) });
  const specialised = (["mine", "farm", "power_plant", "research_facility"] as const).some((b) => f.overview.territories.some((t) => levelOf(t, b) >= 3));
  const top = Math.max(0, ...f.overview.territories.map((t) => BUILDING_TYPES.filter((b) => levelOf(t, b) >= MAX_BUILDING_LEVEL).length));
  const chapters: Omit<Chapter, "complete">[] = [
    {
      id: "establishment", title: "Establishment", aim: "Make your first settlement work.",
      objectives: [
        build("headquarters", 1, "Build the Headquarters", "Everything else depends on it."),
        build("mine", 1, "Start mining", "Iron goes into every building."),
        { id: "collect", title: "Collect your production", detail: "Goods wait in the base until you collect them.", action: "base", state: stepState("collect", f) },
        build("power_plant", 1, "Secure your power", "Supplies the other buildings and refines fuel."),
      ],
    },
    {
      id: "self-sufficiency", title: "Self-Sufficiency", aim: "Produce everything your settlement needs.",
      objectives: [
        build("farm", 1, "Grow your own food", "A Farm does best on fertile land."),
        build("warehouse", 1, "Expand your storage", "Production runs longer between visits."),
        build("research_facility", 1, "Begin research", "Every upgrade needs research."),
        build("headquarters", 2, "Raise the Headquarters to level 2", "Lets every other building grow."),
        build("mine", 2, "Raise the Mine to level 2", "Doubles what the Mine can produce when it has full power."),
      ],
    },
    {
      id: "command", title: "Command", aim: "Prepare the people who will lead your forces.",
      objectives: [
        { id: "name", title: "Name your Commander", detail: "Free. You need one to launch an attack.", action: "commander", state: f.commanderUnknown ? { kind: "blocked", reason: "Reaching your Commander…" } : plain(f.commanderNamed) },
        { id: "doctrine", title: "Choose a doctrine", detail: "Your Commander's portrait, voice and character. Permanent.", action: "commander", state: f.commanderUnknown ? { kind: "blocked", reason: "Reaching your Commander…" } : f.commanderNamed ? plain(!!f.doctrine) : { kind: "blocked", reason: "Name your Commander first." } },
        { id: "lesson", title: "Pass a lesson", detail: "Short and free, in the Academy.", action: "lessons", state: plain((f.lessons ?? 0) > 0) },
        { id: "officer", title: "Prepare an officer", detail: "Lets you do more at once. You never need one to play.", action: "commander", optional: true, state: plain((f.officers ?? 0) > 0) },
        { id: "battle", title: "See your first battle through", detail: "Attack or be attacked. You choose the target and confirm before anything launches.", action: "battle", optional: true, state: plain(f.battles > 0) },
      ],
    },
    {
      id: "expansion", title: "Expansion", aim: "Decide what kind of power you will be.",
      objectives: [
        build("headquarters", 3, "Raise the Headquarters to level 3", "The highest level a base can reach."),
        { id: "specialise", title: "Specialise your economy", detail: "Bring a Mine, Farm, Power Plant or Research Facility to level 3.", action: "base", state: plain(specialised) },
        { id: "second", title: "Hold a second territory", detail: "Look at the plots next door first. More land is always your choice.", action: "map", optional: true, state: plain(f.overview.territories.length > 1) },
      ],
    },
    {
      id: "influence", title: "Influence", aim: "Make your mark on the world around you.",
      objectives: [
        { id: "developed", title: "Develop one base fully", detail: `Every building at level ${MAX_BUILDING_LEVEL}. ${top} of ${BUILDING_TYPES.length} so far.`, action: "base", state: plain(top === BUILDING_TYPES.length) },
        { id: "trade", title: "Make a trade", detail: "Post an offer or accept one. Another commander has to agree.", action: "market", optional: true, state: plain((f.trades ?? 0) > 0) },
        { id: "faction", title: "Choose a side", detail: "See what the four factions hold, and join one if you like.", action: "faction", optional: true, state: plain(!!f.faction) },
        { id: "victory", title: "Win a battle", detail: "The War Table shows the server's odds before you commit.", action: "battle", optional: true, state: plain((f.attacksWon ?? 0) > 0) },
      ],
    },
  ];
  return chapters.map((ch) => ({ ...ch, complete: ch.objectives.every((o) => o.optional || o.state.kind === "done") }));
}

/** The chapter to work on and the objective to do next in it; null once every chapter is complete. */
export function currentObjective(chapters: readonly Chapter[]): { chapter: Chapter; objective: Objective } | null {
  const chapter = chapters.find((c) => !c.complete);
  if (!chapter) return null;
  const open = chapter.objectives.filter((o) => !o.optional && o.state.kind !== "done");
  return { chapter, objective: open.find((o) => o.state.kind === "ready") ?? open.find((o) => o.state.kind === "waiting") ?? open[0] };
}

/** Something free to do while an objective is being saved up for or built. Never a building: those are what is being waited on. */
export function whileWaiting(f: GuideFacts, now: Objective | null): Goal | null {
  if (!now || now.state.kind === "ready") return null;
  const open = nextGoals(f, 20).filter((g) => g.action !== "base" && g.id !== now.id && !(g.id === "lessons" && (f.lessons ?? 0) > 0));
  // What also finishes a later chapter comes first.
  return ["name", "doctrine", "lessons"].map((id) => open.find((g) => g.id === id)).find(Boolean) ?? open[0] ?? null;
}

/** What this player has really done so far, for the closing screen. */
export function accomplishments(f: GuideFacts): string[] {
  const t = f.overview.territories[0];
  return [
    t && `Territory claimed: plot #${t.plotId}`,
    built(f, "headquarters") && "Headquarters constructed",
    built(f, "mine") && "Mine operational",
    f.overview.collections > 0 && "First production collected",
    f.commanderNamed && f.marks.includes("commander") && f.marks.includes("battle") && "Command systems introduced",
  ].filter((x): x is string => !!x);
}
