import { describe, expect, it } from "vitest";
import { buildWelcomeBriefing } from "./commanderMemory";
import { buildQuickCommand, QUICK_TILE_ORDER } from "./quickCommand";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const territory = (plotId: number, extra: Record<string, unknown> = {}) => ({
  parcelId: `parcel-${plotId}`, plotId, lat: 0, lng: 0, terrain: "plains", influence: 0, defenseLevel: 1, underAttack: false,
  base: { buildings: { headquarters: 1 }, construction: null, stock: {}, accruedAt: NOW },
  rates: {}, capacity: 100, power: { supply: 0, demand: 0, efficiency: 1 },
  advice: { code: "wait", title: "Wait", detail: "" },
  ...extra,
}) as any;

function briefing(over: { territories?: any[]; battles?: any[]; completed?: string[]; officers?: any[]; advice?: any; commander?: any } = {}) {
  return buildWelcomeBriefing({
    lastSeenAt: NOW - 3 * HOUR,
    commander: over.commander ?? { name: "Vesper", archetype: null, lockedUntil: null },
    officers: over.officers ?? [],
    memories: [],
    context: {
      now: NOW, awayMs: 3 * HOUR, completed: over.completed ?? [], battles: over.battles ?? [],
      overview: { advice: over.advice ?? { code: "done" }, territories: over.territories ?? [territory(4)] } as any,
    },
  });
}
const mem = (title: string, occurredAt: number, kind: "battle" | "construction" | "objective" = "battle") => ({ title, occurredAt, kind, importance: 2 as const });
const tile = (tiles: ReturnType<typeof buildQuickCommand>, id: string) => tiles.find((t) => t.id === id)!;

describe("buildQuickCommand", () => {
  it("always offers the six tiles in a fixed order", () => {
    expect(buildQuickCommand(briefing(), [], NOW).map((t) => t.id)).toEqual(["collect", "threats", "construction", "territory", "battle", "history"]);
    expect(QUICK_TILE_ORDER).toHaveLength(6);
  });

  it("collect: totals what is waiting and collects from the base holding the most, using the existing collect action", () => {
    const t = tile(buildQuickCommand(briefing({
      territories: [territory(4, { base: { buildings: { headquarters: 1 }, construction: null, stock: { iron: 40.7, fuel: 10 }, accruedAt: NOW } }), territory(5, { base: { buildings: {}, construction: null, stock: { iron: 5 }, accruedAt: NOW } })],
    }), [], NOW), "collect");
    expect(t).toMatchObject({ count: 55, urgency: "ready", target: { kind: "action", action: { kind: "collect", parcelId: "parcel-4" } } });
    expect(t.summary).toBe("45 iron, 10 fuel waiting");
  });

  it("collect: says so when nothing is waiting and does not offer an action", () => {
    expect(tile(buildQuickCommand(briefing(), [], NOW), "collect")).toMatchObject({ count: 0, urgency: "idle", summary: "Nothing waiting", target: { kind: "none" } });
  });

  it("threats: shows who is attacking now, flags it as an alert and opens that base's defences", () => {
    const t = tile(buildQuickCommand(briefing({
      battles: [
        { plotId: 6, parcelId: "p6", opponent: "SPECTRE", role: "defender", resolveTs: NOW + 600_000, won: null },
        { plotId: 7, parcelId: "p7", opponent: "KRONOS", role: "defender", resolveTs: NOW + 900_000, won: null },
      ],
    }), [], NOW), "threats");
    expect(t).toMatchObject({ count: 2, urgency: "alert", target: { kind: "action", action: { kind: "view_defenses", parcelId: "p6" } } });
    expect(t.summary).toBe("SPECTRE is attacking Plot #6 (+1 more)");
  });

  it("threats: with no attack running it reports recorded attacks since the last visit, never an invented one", () => {
    const quiet = tile(buildQuickCommand(briefing(), [], NOW), "threats");
    expect(quiet).toMatchObject({ count: 0, urgency: "idle", summary: "No incoming attacks", target: { kind: "none" } });
    const hit = tile(buildQuickCommand(briefing({
      battles: [{ plotId: 6, parcelId: "p6", opponent: "KRONOS", role: "defender", resolveTs: NOW - HOUR, won: false }],
    }), [], NOW), "threats");
    expect(hit).toMatchObject({ count: 0, urgency: "info" });
    expect(hit.summary).toBe("No attack running. KRONOS attacked 1 time while you were away");
  });

  it("construction: lists what finished and how much is still building, expanding in place", () => {
    const t = tile(buildQuickCommand(briefing({
      completed: ["Mine level 2 on plot #4"],
      territories: [territory(4), territory(5, { base: { buildings: {}, construction: { type: "mine", level: 1, startedAt: NOW - 1, completesAt: NOW + 1 }, stock: {}, accruedAt: NOW } })],
    }), [], NOW), "construction");
    expect(t).toMatchObject({ count: 1, urgency: "info", target: { kind: "expand" }, lines: ["Mine level 2 on plot #4"] });
    expect(t.summary).toBe("1 finished · 1 still building");
    const none = tile(buildQuickCommand(briefing(), [], NOW), "construction");
    expect(none).toMatchObject({ count: 0, summary: "Nothing finished", target: { kind: "none" }, lines: [] });
  });

  it("construction: once the visit clock has moved, falls back to the Commander's recorded builds, labelled as record, newest first", () => {
    const memories = [
      mem("Farm level 1 on Plot #4", NOW - 5 * HOUR, "construction"),
      mem("Mine level 1 on Plot #4", NOW - 2 * HOUR, "construction"),
      mem("We held Plot #4 against KRONOS", NOW - HOUR, "battle"),
    ];
    const t = tile(buildQuickCommand(briefing(), memories, NOW), "construction");
    expect(t).toMatchObject({ count: 0, urgency: "idle", target: { kind: "expand" }, summary: "Nothing new since your last report · 2 builds on record" });
    expect(t.lines).toEqual(["Mine level 1 on Plot #4", "Farm level 1 on Plot #4"]);
    // New completions always win over the record.
    expect(tile(buildQuickCommand(briefing({ completed: ["Mine level 2 on plot #4"] }), memories, NOW), "construction").lines).toEqual(["Mine level 2 on plot #4"]);
  });

  it("territory: opens a base, or claims the free starter plot when there is none", () => {
    const t = tile(buildQuickCommand(briefing({ territories: [territory(4), territory(5)] }), [], NOW), "territory");
    expect(t).toMatchObject({ count: 2, summary: "2 territories", target: { kind: "action", action: { kind: "open_base", parcelId: "parcel-4" } } });
    const fresh = tile(buildQuickCommand(briefing({ territories: [], advice: { code: "claim_starter" } }), [], NOW), "territory");
    expect(fresh).toMatchObject({ count: 0, urgency: "ready", target: { kind: "action", action: { kind: "claim_starter" } } });
    expect(tile(buildQuickCommand(briefing({ territories: [territory(4)] }), [], NOW), "territory").summary).toBe("1 territory");
  });

  it("battle: reports the Commander's and Officers' real readiness and opens the Commander to choose a target", () => {
    const t = tile(buildQuickCommand(briefing({
      commander: { name: "Vesper", archetype: null, lockedUntil: NOW + 30 * 60_000 },
      officers: [{ id: "o1", name: "Reaper #1", tier: "reaper", lockedUntil: undefined }],
    }), [], NOW), "battle");
    expect(t.target).toEqual({ kind: "open_commander" });
    expect(t.lines).toEqual(["I am still regrouping after our last attack: ready in 30 minutes", "Reaper #1 is ready for orders"]);
    expect(t.summary).toBe("I am still regrouping after our last attack: ready in 30 minutes");
    expect(tile(buildQuickCommand(briefing(), [], NOW), "battle").summary).toBe("Choose a target with your Commander");
  });

  it("history: leaves out the current objective, which is a plan and not something that happened", () => {
    const t = tile(buildQuickCommand(briefing(), [mem("Current objective: Build the Power Plant", NOW, "objective"), mem("We held Plot #4", NOW - HOUR)], NOW), "history");
    expect(t.lines).toEqual(["We held Plot #4 · 1 hour ago"]);
    expect(t.count).toBe(1);
  });

  it("history: the five most recent recorded memories, newest first, and nothing when there are none", () => {
    const memories = Array.from({ length: 7 }, (_, i) => mem(`Event ${i}`, NOW - (7 - i) * HOUR));
    const t = tile(buildQuickCommand(briefing(), memories, NOW), "history");
    expect(t.lines).toEqual(["Event 6 · 1 hour ago", "Event 5 · 2 hours ago", "Event 4 · 3 hours ago", "Event 3 · 4 hours ago", "Event 2 · 5 hours ago"]);
    expect(t).toMatchObject({ count: 7, summary: "Event 6", target: { kind: "expand" } });
    expect(tile(buildQuickCommand(briefing(), [], NOW), "history")).toMatchObject({ count: 0, summary: "No history yet", target: { kind: "none" }, lines: [] });
  });
});
