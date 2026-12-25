import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WelcomeBriefing } from "@shared/commanderMemory";
import { WelcomeBackView } from "./WelcomeBackBriefing";
import { CommanderMemoryList } from "./CommanderMemoryPanel";

const briefing: WelcomeBriefing = {
  commanderName: "Vesper", archetype: null, awayMs: 3 * 3_600_000,
  happened: ["Held Plot #4 against KRONOS"],
  collect: { total: 50, parcelId: "p4", plotId: 4, summary: "40 iron, 10 fuel" },
  completed: ["Mine level 2 on plot #4"],
  threats: [{ parcelId: "p6", plotId: 6, opponent: "SPECTRE", resolveTs: 1 }],
  officerReports: ["Reaper #1 is ready for orders"],
  remembered: "Our first settlement: Plot #4",
  attackers: [{ opponent: "SPECTRE", attacks: 1, held: 0, lost: 0, running: 1 }, { opponent: "KRONOS", attacks: 1, held: 1, lost: 0, running: 0 }],
  subplotWar: [],
  territories: { count: 2, constructing: 0, firstParcelId: "p4" },
  actions: [
    { kind: "view_defenses", parcelId: "p6", label: "Defend Plot #6" },
    { kind: "collect", parcelId: "p4", label: "Collect Plot #4" },
    { kind: "open_base", parcelId: "p4", label: "Open Plot #4" },
  ],
};
const view = (b: WelcomeBriefing) => renderToStaticMarkup(createElement(WelcomeBackView, { briefing: b, onAction: () => {}, onClose: () => {} }));

describe("WelcomeBackView", () => {
  it("greets by the Commander's name and shows threats, events, construction, collection, Officers and a memory", () => {
    const html = view(briefing);
    expect(html).toContain("Welcome back. Vesper reporting.");
    expect(html).toContain("away 3 hours");
    expect(html).toContain("SPECTRE is attacking Plot #6");
    expect(html).toContain("Held Plot #4 against KRONOS");
    expect(html).toContain("Mine level 2 on plot #4");
    expect(html).toContain("40 iron, 10 fuel");
    expect(html).toContain("Reaper #1 is ready for orders");
    expect(html).toContain("I remember: Our first settlement: Plot #4.");
  });

  it("offers exactly the three recommended actions, in order", () => {
    const html = view(briefing);
    expect(html.match(/data-testid="welcome-action-\d"/g)).toHaveLength(3);
    expect(html.indexOf("Defend Plot #6")).toBeLessThan(html.indexOf("Collect Plot #4"));
  });

  it("lists subplot battles for the returning defender, with a way to the territory, and is not 'quiet'", () => {
    const html = view({ ...briefing, happened: [], completed: [], threats: [], collect: null, subplotWar: [
      { id: "b1", role: "defender", won: false, headline: "Alice captured your subplot 4 on plot #12", counterpart: "Alice", plotId: 12, subIndex: 3, parcelId: "parcel-12", ts: 1, unseen: true },
    ] });
    expect(html).toContain("Alice captured your subplot 4 on plot #12");
    expect(html).toContain('data-testid="welcome-subplot-go-b1"');
    expect(html).toContain("Show Plot #12");
    expect(html).not.toContain("The frontier was quiet");
  });

  it("says the frontier was quiet when nothing happened, and hides empty sections", () => {
    const html = view({ ...briefing, happened: [], completed: [], threats: [], collect: null });
    expect(html).toContain("The frontier was quiet while you were away.");
    expect(html).not.toContain("welcome-threats");
    expect(html).not.toContain("welcome-collect");
  });
});

describe("CommanderMemoryList", () => {
  it("lists memories without the objective, which is shown on its own", () => {
    const html = renderToStaticMarkup(createElement(CommanderMemoryList, { memories: [
      { id: "o", kind: "objective", key: "objective", occurredAt: 3, title: "Current objective: Build a Mine", body: "", refs: {}, importance: 1 },
      { id: "b", kind: "battle", key: "battle:x", occurredAt: 2, title: "We held Plot #7 against KRONOS", body: "", refs: {}, importance: 2 },
      { id: "n", kind: "naming", key: "naming", occurredAt: 1, title: "You named me Vesper", body: "", refs: {}, importance: 3 },
    ] }));
    expect(html).toMatch(/commander-memory-objective"[^>]*>Current objective: Build a Mine</);
    expect(html.indexOf("We held Plot #7")).toBeLessThan(html.indexOf("You named me Vesper"));
    expect(html.match(/<li/g)).toHaveLength(2);
  });

  it("invites the player to start when there are no memories yet", () => {
    expect(renderToStaticMarkup(createElement(CommanderMemoryList, { memories: [] }))).toContain("Nothing yet");
  });

  it("answers who attacked, labels threats as needing attention now and marks the best next action", () => {
    const html = view(briefing);
    expect(html).toContain('data-testid="welcome-attackers"');
    expect(html).toContain("SPECTRE: 1 attack, still running");
    expect(html).toContain("KRONOS: 1 attack, 1 held");
    expect(html).toContain("Needs your attention now");
    expect(html).toContain('data-testid="welcome-best-action"');
    expect(html.indexOf("Best next action")).toBeLessThan(html.indexOf("Defend Plot #6"));
  });

  it("shows no attacker section when nobody attacked", () => {
    expect(view({ ...briefing, attackers: [], threats: [] })).not.toContain('data-testid="welcome-attackers"');
  });
});
