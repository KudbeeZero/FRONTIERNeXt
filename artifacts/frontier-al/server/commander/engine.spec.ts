import { describe, it, expect } from "vitest";
import {
  advise, capacityOf, emptyStock, newBase, powerOf, ratesPerMinute, terrainOf,
  type TerritoryOverview, type TerritoryView, type Stock, type Buildings,
} from "@shared/territory";
import type { CommanderContext } from "@shared/commander";
import { briefing, parseCommand, respond, starterClaimedReply, threatStatus } from "./engine";

const NOW = 5_000_000;
const rich: Stock = { iron: 900, fuel: 900, crystal: 900, food: 900, research: 900 };

function view(plotId: number, buildings: Buildings = {}, stock: Partial<Stock> = {}): TerritoryView {
  const terrain = terrainOf("plains", 100);
  const base = { ...newBase(NOW), buildings, stock: { ...emptyStock(), ...stock } };
  return {
    parcelId: `p${plotId}`, plotId, lat: 0, lng: 0, terrain, influence: 100, defenseLevel: 1, underAttack: false,
    base, rates: ratesPerMinute(buildings, terrain), capacity: capacityOf(buildings), power: powerOf(buildings),
    advice: advise({ base, terrain, inventory: rich }),
  };
}

function ctx(territories: TerritoryView[], extra: Partial<CommanderContext> = {}): CommanderContext {
  const overview: TerritoryOverview = {
    serverNow: NOW, inventory: rich, starterAvailable: territories.length === 0, collections: 0,
    territories, advice: advise({ base: null, terrain: null, inventory: rich }), tutorial: [],
  };
  return {
    now: NOW, playerName: "Tester", faction: "KRONOS", overview, selected: null, neighbors: [], battles: [],
    awayMs: null, completed: [], starterEnabled: true, events: [], focus: "balanced", ...extra,
  };
}

describe("parsing", () => {
  it.each([
    ["help", "help"],
    ["what should I do now?", "next"],
    ["how much iron do I have", "resources"],
    ["am I under attack?", "threats"],
    ["who is near me - any enemies?", "threats"],
    ["collect everything", "collect"],
    ["build a mine", "build"],
    ["upgrade the power plant", "build"],
    ["scan this plot", "scan"],
    ["attack plot #12", "attack"],
    ["attack NEXUS-7 now", "attack"],
    ["please raid them", "attack"],
    ["attack report", "threats"],
    ["any attacks on me?", "threats"],
    ["buy plot 9", "spend"],
    ["transfer my nft", "spend"],
    ["what happened while i was away", "brief"],
    ["sing me a song", "unknown"],
  ])("%s → %s", (text, intent) => {
    expect(parseCommand(text).intent).toBe(intent);
  });

  it("picks out the building and plot", () => {
    expect(parseCommand("build a farm on plot #42")).toMatchObject({ building: "farm", plotId: 42 });
  });
});

describe("advice wording", () => {
  it("does not call an upgrade \"required first\"", () => {
    const reply = respond(ctx([view(1, { headquarters: 1, mine: 1, farm: 1, power_plant: 1, warehouse: 1, research_facility: 1 })]), "what next?");
    expect(reply.lines.join(" ")).toContain("Upgrade the Headquarters");
    expect(reply.lines.join(" ")).not.toMatch(/required first/i);
  });
});

describe("authority", () => {
  it("never offers to spend, transfer or attack by itself", () => {
    const c = ctx([view(1, { headquarters: 1 })]);
    for (const text of ["buy plot 9", "transfer my nft", "declare war on everyone", "launch a strike"]) {
      expect(respond(c, text).actions).toEqual([]);
    }
  });

  it("offers a build as a button with its cost, and only when it is possible", () => {
    const ok = respond(ctx([view(1, { headquarters: 1 })]), "build a mine");
    expect(ok.actions).toMatchObject([{ kind: "build", parcelId: "p1", building: "mine", level: 1 }]);
    expect(ok.actions[0].label).toContain("50 iron");
    const blocked = respond(ctx([view(1)]), "build a mine");
    expect(blocked.actions.some((a) => a.kind === "build")).toBe(false);
    expect(blocked.lines.join(" ")).toContain("Headquarters first");
  });
});

describe("truthfulness", () => {
  it("says there is no territory instead of inventing one", () => {
    const r = respond(ctx([]), "resources");
    expect(r.lines.join(" ")).toContain("no territory producing");
  });

  it("reports only the battles and neighbours it was given", () => {
    const quiet = respond(ctx([view(1)]), "threats").lines.join(" ");
    expect(quiet).toContain("No attacks are in progress");
    expect(quiet).toContain("No one else holds land within");

    const c = ctx([view(1)], {
      battles: [{ plotId: 1, parcelId: "p1", opponent: "SPECTRE", role: "defender", resolveTs: NOW + 120_000, won: null }],
      neighbors: [{ parcelId: "x", plotId: 2, ownerName: "SPECTRE", nearPlotId: 1, degrees: 1.4 }],
    });
    expect(threatStatus(c)).toBe("under_attack");
    const loud = respond(c, "threats").lines.join(" ");
    expect(loud).toContain("UNDER ATTACK: SPECTRE on plot #1, resolves in 2 min");
    expect(loud).toContain("plot #2 (SPECTRE), 1.4°");
  });

  it("briefs a returning player from what actually happened", () => {
    const c = ctx([view(1, { headquarters: 1, mine: 1 }, { iron: 40 })], {
      awayMs: 30 * 60_000,
      completed: ["Mine level 1 on plot #1"],
      battles: [{ plotId: 1, parcelId: "p1", opponent: "KRONOS", role: "defender", resolveTs: NOW - 60_000, won: false }],
    });
    const text = briefing(c).lines.join(" ");
    expect(text).toContain("You were away 30 min");
    expect(text).toContain("Construction finished: Mine level 1 on plot #1");
    expect(text).toContain("against KRONOS: you lost");
    expect(text).toContain("40 iron");
  });

  it("speaks with the faction's voice", () => {
    expect(briefing(ctx([])).lines[0]).toContain("Commander on deck");
    expect(briefing(ctx([], { faction: null })).lines[0]).toBe("Command staff online.");
  });
});

describe("history, explanations and focus", () => {
  const text = (lines: string[]) => lines.join(" | ");

  it("reports only recorded events, with their age", () => {
    const r = respond(ctx([view(1)], { events: [{ ts: NOW - 120_000, text: "Mined plot #1" }] }), "history");
    expect(r.intent).toBe("history");
    expect(text(r.lines)).toContain("From the game record");
    expect(text(r.lines)).toContain("2 min ago: Mined plot #1");
    expect(text(respond(ctx([view(1)]), "history").lines)).toContain("No recorded events yet");
  });

  it("explains a recommendation with the numbers behind it", () => {
    const r = respond(ctx([view(1)]), "why?");
    expect(r.intent).toBe("why");
    expect(text(r.lines)).toContain("Headquarters");
    expect(text(r.lines)).toContain("You hold 900 iron");
    expect(text(r.lines)).toContain("fixed game rules");
  });

  it("offers a focus and only changes it when pressed", () => {
    const r = respond(ctx([view(1)]), "focus production");
    expect(r.intent).toBe("focus");
    expect(r.actions).toEqual([{ kind: "set_focus", focus: "production", label: "Set focus: production" }]);
    expect(respond(ctx([view(1)]), "focus research").actions[0]).toMatchObject({ focus: "research" });
  });

  it("adds a suggestion toward the chosen focus", () => {
    const built = view(1, { headquarters: 1 });
    const r = respond(ctx([built], { focus: "research" }), "next");
    expect(text(r.lines)).toContain("research focus");
    expect(r.actions.some((a) => a.kind === "build" && a.building === "research_facility")).toBe(true);
  });

  it("speaks in the faction's own voice about threats", () => {
    const quiet = (faction: string) => text(respond(ctx([view(1)], { faction }), "threats").lines);
    expect(quiet("KRONOS")).toContain("Perimeter holds");
    expect(quiet("SPECTRE")).toContain("Nothing moves");
  });
});

describe("starter claim confirmation", () => {
  it("replaces the free-plot offer with next steps for the claimed plot", () => {
    const r = starterClaimedReply({ parcelId: "p42", plotId: 42 });
    expect(r.lines.join(" ")).toMatch(/#42/);
    expect(r.actions.some((a) => a.kind === "claim_starter")).toBe(false);
    expect(r.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "open_base", parcelId: "p42" }),
      expect.objectContaining({ kind: "focus", parcelId: "p42" }),
    ]));
  });
});
