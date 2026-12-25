import { describe, expect, it } from "vitest";
import { buildWelcomeBriefing, deriveMemories, formatAway, memoriesToMarkdown, type MemoryFacts } from "./commanderMemory";

const NOW = 1_800_000_000_000;
const territory = (plotId: number, extra: Record<string, unknown> = {}) => ({
  parcelId: `parcel-${plotId}`, plotId, lat: 0, lng: 0, terrain: "plains", influence: 0, defenseLevel: 1, underAttack: false,
  base: { buildings: {}, construction: null, stock: {}, accruedAt: NOW },
  rates: {}, capacity: 100, power: { supply: 0, demand: 0, efficiency: 1 },
  advice: { code: "wait", title: "Wait", detail: "" },
  ...extra,
}) as any;

function facts(over: Partial<MemoryFacts> = {}, ctx: Record<string, unknown> = {}): MemoryFacts {
  return {
    now: NOW,
    commander: { id: "pc", name: "Vesper", createdAt: NOW - 10_000, archetype: null },
    context: {
      overview: { serverNow: NOW, inventory: {}, starterAvailable: false, collections: 0, territories: [], advice: { code: "done", title: "", detail: "" }, tutorial: [] } as any,
      battles: [], events: [], focus: "balanced", completed: [],
      ...ctx,
    } as any,
    officers: [],
    equippedOfficerId: null,
    ...over,
  };
}

describe("deriveMemories", () => {
  it("remembers the naming, the first settlement and the first Headquarters", () => {
    const m = deriveMemories(facts({}, {
      overview: { territories: [territory(1211, { base: { buildings: { headquarters: 1 }, construction: null, stock: {}, accruedAt: NOW } }), territory(2274)], advice: { code: "done" } },
      events: [{ ts: NOW - 5_000, text: "Claimed your free starter plot" }],
    }));
    const keys = m.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["naming", "first_settlement", "build:parcel-1211:headquarters:1"]));
    expect(m.find((x) => x.key === "first_settlement")).toMatchObject({ occurredAt: NOW - 5_000, title: "Our first settlement: Plot #1211" });
    expect(m.find((x) => x.key === "build:parcel-1211:headquarters:1")?.title).toBe("First Headquarters completed on Plot #1211");
  });

  it("is deterministic: the same facts produce the same keys, so re-ingestion is a no-op", () => {
    const f = facts({}, { overview: { territories: [territory(5), territory(9), territory(12)], advice: { code: "done" } } });
    expect(deriveMemories(f).map((x) => x.key)).toEqual(deriveMemories(f).map((x) => x.key));
    expect(new Set(deriveMemories(f).map((x) => x.key)).size).toBe(deriveMemories(f).length);
  });

  it("remembers resolved battles in both roles, and not running ones", () => {
    const m = deriveMemories(facts({}, {
      battles: [
        { plotId: 7, parcelId: "p7", opponent: "KRONOS", role: "defender", resolveTs: NOW - 1, won: true },
        { plotId: 8, parcelId: "p8", opponent: "NEXUS-7", role: "attacker", resolveTs: NOW - 2, won: false },
        { plotId: 9, parcelId: "p9", opponent: "SPECTRE", role: "defender", resolveTs: NOW + 60_000, won: null },
      ],
    }));
    const battles = m.filter((x) => x.kind === "battle").map((x) => x.title);
    expect(battles).toEqual(["We held Plot #7 against KRONOS", "Our raid on Plot #8 was repelled by NEXUS-7"]);
  });

  it("never says a main-plot raid took or lost a plot: ownership does not change", () => {
    const m = deriveMemories(facts({}, {
      battles: [
        { plotId: 7, parcelId: "p7", opponent: "KRONOS", role: "attacker", resolveTs: NOW - 1, won: true },
        { plotId: 8, parcelId: "p8", opponent: "NEXUS-7", role: "defender", resolveTs: NOW - 2, won: false },
      ],
    }));
    const titles = m.filter((x) => x.kind === "battle").map((x) => x.title);
    expect(titles).toEqual(["We won the raid on Plot #7; KRONOS keeps the plot", "NEXUS-7 won a raid on Plot #8; we keep the plot"]);
    for (const t of titles) expect(t).not.toMatch(/\b(took|lost|capture)/i);
  });

  it("describes the away report truthfully for raids won, repelled and suffered", () => {
    const b = buildWelcomeBriefing({
      lastSeenAt: NOW - 3_600_000, commander: null, officers: [], memories: [],
      context: { now: NOW, awayMs: 1, completed: [], overview: { advice: { code: "done" }, territories: [] } as any, battles: [
        { plotId: 7, parcelId: "p7", opponent: "KRONOS", role: "attacker", resolveTs: NOW - 10, won: true },
        { plotId: 8, parcelId: "p8", opponent: "NEXUS-7", role: "attacker", resolveTs: NOW - 20, won: false },
        { plotId: 9, parcelId: "p9", opponent: "SPECTRE", role: "defender", resolveTs: NOW - 30, won: false },
      ] },
    });
    expect(b.happened).toEqual([
      "Won the raid on Plot #7 against KRONOS: the plot stays theirs",
      "Raid on Plot #8 was repelled by NEXUS-7",
      "SPECTRE won a raid on Plot #9: you keep the plot, but its influence is damaged until repaired",
    ]);
    expect(b.happened.join(" ")).not.toMatch(/\b(Took|Lost|Failed to take)\b/);
  });

  it("remembers Officers and the one assigned to lead, doctrine and focus preferences, and the current objective", () => {
    const m = deriveMemories(facts({
      commander: { id: "pc", name: "Vesper", createdAt: 1, archetype: "diplomat" },
      officers: [{ id: "o1", name: "Reaper #1", tier: "reaper" }],
      equippedOfficerId: "o1",
    }, { focus: "economy", overview: { territories: [territory(3)], advice: { code: "build", title: "Build a Mine", detail: "Mines feed everything." } } }));
    expect(m.map((x) => x.key)).toEqual(expect.arrayContaining(["officer:o1", "officer_assigned:o1", "doctrine:diplomat", "focus:economy", "objective"]));
  });

  it("has nothing about a player with no Commander and no territory but the objective", () => {
    expect(deriveMemories(facts({ commander: null }))).toEqual([]);
  });
});

describe("memoriesToMarkdown", () => {
  it("renders an Obsidian-compatible note with frontmatter and wiki links", () => {
    const md = memoriesToMarkdown('Vesper "Kade"', [
      { id: "1", kind: "first_settlement", key: "first_settlement", occurredAt: NOW, title: "Our first settlement: Plot #1", body: "Everything began at [[Plot #1]].", refs: { plotIds: [1] }, importance: 3 },
    ]);
    expect(md.startsWith("---\ncommander: \"Vesper 'Kade'\"\nmemories: 1\nsource: frontier-postgres\n---")).toBe(true);
    expect(md).toContain("## First settlement");
    expect(md).toContain("[[Plot #1]]");
  });
});

describe("buildWelcomeBriefing", () => {
  const base = {
    lastSeenAt: NOW - 3 * 3_600_000,
    commander: { name: "Vesper", archetype: null, lockedUntil: NOW + 30 * 60_000 },
    officers: [{ id: "o1", name: "Reaper #1", tier: "reaper", lockedUntil: NOW + 7_200_000 }],
    memories: [{ title: "You named me Vesper", importance: 3 as const, occurredAt: 1, kind: "naming" as const }],
  };
  it("reports what happened, what to collect, threats, Officer reports, a memory and three actions", () => {
    const b = buildWelcomeBriefing({
      ...base,
      context: {
        now: NOW, awayMs: 3 * 3_600_000, completed: ["Mine level 2 on plot #4"],
        battles: [
          { plotId: 4, parcelId: "p4", opponent: "KRONOS", role: "defender", resolveTs: NOW - 3_600_000, won: true },
          { plotId: 4, parcelId: "p4", opponent: "KRONOS", role: "defender", resolveTs: NOW - 5 * 3_600_000, won: false },
          { plotId: 6, parcelId: "p6", opponent: "SPECTRE", role: "defender", resolveTs: NOW + 600_000, won: null },
        ],
        overview: {
          advice: { code: "build" },
          territories: [
            territory(4, { base: { buildings: { headquarters: 1 }, construction: null, stock: { iron: 40.7, fuel: 10 }, accruedAt: NOW } }),
            territory(6, { advice: { code: "build", building: "mine", title: "Build a Mine", detail: "" } }),
          ],
        } as any,
      },
    });
    expect(b.happened).toEqual(["Held Plot #4 against KRONOS"]);
    expect(b.collect).toEqual({ total: 50, parcelId: "parcel-4", plotId: 4, summary: "40 iron, 10 fuel" });
    expect(b.completed).toEqual(["Mine level 2 on plot #4"]);
    expect(b.threats).toEqual([{ parcelId: "p6", plotId: 6, opponent: "SPECTRE", resolveTs: NOW + 600_000 }]);
    expect(b.officerReports[0]).toMatch(/^I am still regrouping/);
    expect(b.officerReports[1]).toBe("Reaper #1 is deployed, back in 2 hours");
    expect(b.remembered).toBe("You named me Vesper");
    expect(b.actions.map((a) => a.kind)).toEqual(["view_defenses", "collect", "build"]);
  });

  it("counts territories and those still building, and names the first one to open", () => {
    const building = { base: { buildings: {}, construction: { type: "mine", level: 1, startedAt: NOW - 1, completesAt: NOW + 1 }, stock: {}, accruedAt: NOW } };
    const b = buildWelcomeBriefing({
      ...base,
      context: { now: NOW, awayMs: 1, completed: [], battles: [], overview: { advice: { code: "done" }, territories: [territory(4), territory(5, building), territory(6, building)] } as any },
    });
    expect(b.territories).toEqual({ count: 3, constructing: 2, firstParcelId: "parcel-4" });
    const none = buildWelcomeBriefing({ ...base, context: { now: NOW, awayMs: 1, completed: [], battles: [], overview: { advice: { code: "claim_starter" }, territories: [] } as any } });
    expect(none.territories).toEqual({ count: 0, constructing: 0, firstParcelId: null });
  });

  it("recalls an older memory instead of repeating what happened while the player was away", () => {
    const b = buildWelcomeBriefing({
      ...base,
      memories: [
        { title: "We lost Plot #4 to KRONOS.", importance: 3 as const, occurredAt: NOW - 3_600_000, kind: "battle" as const },
        { title: "Our first settlement: Plot #4", importance: 3 as const, occurredAt: NOW - 9 * 3_600_000, kind: "first_settlement" as const },
        { title: "You named me Vesper", importance: 3 as const, occurredAt: NOW - 10 * 3_600_000, kind: "naming" as const },
      ],
      context: { now: NOW, awayMs: 3 * 3_600_000, completed: [], battles: [], overview: { advice: null, territories: [] } as any },
    });
    expect(b.remembered).toBe("You named me Vesper");
  });

  it("does not recall a battle the away report already covers, even if it is the oldest memory", () => {
    const b = buildWelcomeBriefing({
      ...base,
      memories: [
        { title: "We lost Plot #4 to KRONOS.", importance: 3 as const, occurredAt: NOW - 2 * 3_600_000, kind: "battle" as const },
        { title: "You named me Vesper", importance: 3 as const, occurredAt: NOW - 3_600_000, kind: "naming" as const },
      ],
      context: { now: NOW, awayMs: 3 * 3_600_000, completed: [], battles: [], overview: { advice: null, territories: [] } as any },
    });
    expect(b.remembered).toBe("You named me Vesper");
  });

  it("still recalls something on a first return when every memory is new", () => {
    const b = buildWelcomeBriefing({
      ...base,
      memories: [{ title: "We lost Plot #4 to KRONOS.", importance: 3 as const, occurredAt: NOW - 3_600_000, kind: "battle" as const }],
      context: { now: NOW, awayMs: 3 * 3_600_000, completed: [], battles: [], overview: { advice: null, territories: [] } as any },
    });
    expect(b.remembered).toBe("We lost Plot #4 to KRONOS.");
  });

  it("counts each attacker since the last visit, with holds, losses and running attacks, and ignores older battles", () => {
    const b = buildWelcomeBriefing({
      ...base,
      context: {
        now: NOW, awayMs: 3 * 3_600_000, completed: [],
        battles: [
          { plotId: 4, parcelId: "p4", opponent: "KRONOS", role: "defender", resolveTs: NOW - 3_600_000, won: true },
          { plotId: 5, parcelId: "p5", opponent: "KRONOS", role: "defender", resolveTs: NOW - 2 * 3_600_000, won: false },
          { plotId: 6, parcelId: "p6", opponent: "SPECTRE", role: "defender", resolveTs: NOW + 600_000, won: null },
          { plotId: 7, parcelId: "p7", opponent: "OLDFOE", role: "defender", resolveTs: NOW - 9 * 3_600_000, won: false },
          { plotId: 8, parcelId: "p8", opponent: "VICTIM", role: "attacker", resolveTs: NOW - 3_600_000, won: true },
        ],
        overview: { advice: null, territories: [] } as any,
      },
    });
    expect(b.attackers).toEqual([
      { opponent: "KRONOS", attacks: 2, held: 1, lost: 1, running: 0 },
      { opponent: "SPECTRE", attacks: 1, held: 0, lost: 0, running: 1 },
    ]);
  });

  it("never offers more than three actions and falls back to opening a base", () => {
    const b = buildWelcomeBriefing({
      ...base, officers: [], commander: null, memories: [],
      context: { now: NOW, awayMs: null, completed: [], battles: [], overview: { advice: { code: "done" }, territories: [territory(1), territory(2), territory(3), territory(4)] } as any },
    });
    expect(b.actions).toHaveLength(3);
    expect(b.actions.every((a) => a.kind === "open_base")).toBe(true);
    expect(b.commanderName).toBeNull();
  });

  it("formats time away for people", () => {
    expect(formatAway(null)).toBe("since your first landing");
    expect(formatAway(5 * 60_000)).toBe("5 minutes");
    expect(formatAway(60_000)).toBe("1 minute");
    expect(formatAway(0)).toBe("1 minute");
    expect(formatAway(30_000)).toBe("1 minute");
    expect(formatAway(3 * 3_600_000)).toBe("3 hours");
    expect(formatAway(4 * 86_400_000)).toBe("4 days");
  });
});

describe("buildWelcomeBriefing subplot war section", () => {
  it("carries only the already viewer-scoped subplot events, capped at eight", () => {
    const view = (i: number) => ({ id: `b${i}`, role: "defender" as const, won: false, headline: `h${i}`, counterpart: "Alice", plotId: 12, subIndex: 3, parcelId: "parcel-12", ts: i, unseen: true });
    const b = buildWelcomeBriefing({
      lastSeenAt: NOW - 1, commander: null, officers: [], memories: [],
      context: { now: NOW, awayMs: 1, completed: [], battles: [], overview: { advice: { code: "done" }, territories: [] } as any },
      subplotWar: Array.from({ length: 10 }, (_, i) => view(i)),
    });
    expect(b.subplotWar).toHaveLength(8);
    expect(buildWelcomeBriefing({
      lastSeenAt: null, commander: null, officers: [], memories: [],
      context: { now: NOW, awayMs: null, completed: [], battles: [], overview: { advice: { code: "done" }, territories: [] } as any },
    }).subplotWar).toEqual([]);
  });
});
