import { describe, it, expect } from "vitest";
import type { GameState } from "@shared/schema";
import { answerCommanderQuestion, questionFromText } from "./commanderAnswers";

const NOW = 1_000_000_000_000;
const SINCE = NOW - 86_400_000;

function parcel(id: string, plotId: number, ownerId: string | null, over: Record<string, unknown> = {}) {
  return { id, plotId, ownerId, biome: "plains", defenseLevel: 2, activeBattleId: null, lat: 0, lng: 0, improvements: [], ...over };
}

function state(over: Record<string, unknown> = {}): GameState {
  const me = {
    id: "me", name: "Me", isAI: false, iron: 60, fuel: 30, crystal: 9, ascend: 42,
    commander: { id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: null },
  };
  const rival = { id: "rival", name: "Rival", isAI: false, iron: 987654, fuel: 111111, crystal: 5, ascend: 7, commander: null };
  return {
    parcels: [
      parcel("p1", 1, "me", { lat: 0, lng: 0, defenseLevel: 4, biome: "forest" }),
      parcel("p2", 2, "me", { lat: 10, lng: 10, defenseLevel: 1, biome: "desert", activeBattleId: "b-live" }),
      parcel("u-near", 3, null, { lat: 0, lng: 1, purchasePriceAlgo: null }), // nearest, but not for sale
      parcel("u-far", 4, null, { lat: 40, lng: 40, purchasePriceAlgo: 0.1 }),
      parcel("u-mid", 6, null, { lat: 0, lng: 2, purchasePriceAlgo: 0.1 }),
      parcel("rival-land", 5, "rival", { lat: -5, lng: -5, defenseLevel: 9 }),
    ],
    players: [me, rival],
    battles: [
      { id: "b-threat", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW + 60_000 },
    ],
    events: [],
    leaderboard: [], currentTurn: 1, lastUpdateTs: NOW, totalPlots: 5, claimedPlots: 3,
    ascendTotalSupply: 1, ascendCirculating: 1, currentSeason: null,
    ...over,
  } as unknown as GameState;
}

const ask = (question: Parameters<typeof answerCommanderQuestion>[0]["question"], s: GameState = state()) =>
  answerCommanderQuestion({ state: s, viewerId: "me", question, now: NOW, since: SINCE });

describe("commander question routing", () => {
  it("maps free text to one of the six questions, or null", () => {
    expect(questionFromText("How is my civilization doing?")).toBe("civilization");
    expect(questionFromText("Which territory needs my attention?")).toBe("attention");
    expect(questionFromText("What can I afford to upgrade?")).toBe("afford_upgrade");
    expect(questionFromText("Where should I expand?")).toBe("expand");
    expect(questionFromText("Am I under attack?")).toBe("under_attack");
    expect(questionFromText("Show me my most vulnerable territory.")).toBe("vulnerable");
    expect(questionFromText("tell me a joke")).toBeNull();
  });
});

describe("commander answers", () => {
  it("summarises the civilization from the viewer's own state", () => {
    const a = ask("civilization");
    expect(a.answer).toContain("You hold 2 territories");
    expect(a.answer).toContain("60 iron, 30 fuel");
    expect(a.answer).toContain("reaper Commander");
    expect(a.evidencePlotIds).toEqual([1, 2]);
  });

  it("points to the territory that needs attention first, with a focus target", () => {
    const a = ask("attention");
    expect(a.answer).toContain("Plot 2 needs you first: under attack now");
    expect(a.focus).toMatchObject({ parcelId: "p2", plotId: 2, lat: 10, lng: 10 });
  });

  it("lists affordable upgrades from the authoritative cost table and targets the weakest plot", () => {
    const a = ask("afford_upgrade");
    // 60 iron and 30 fuel covers defense (50/25) but not yield (75/50).
    expect(a.answer).toContain("defense (50 iron, 25 fuel)");
    expect(a.answer).not.toContain("yield (");
    expect(a.focus?.plotId).toBe(2);
  });

  it("recommends the nearest unclaimed land to an owned plot", () => {
    const a = ask("expand");
    // Plot 3 is nearer but has no price, so it cannot be bought; plot 6 is the nearest for-sale plot.
    expect(a.focus?.plotId).toBe(6);
    expect(a.answer).toContain("plot 6");
    expect(a.evidencePlotIds).toEqual([6, 1]);
  });

  it("reports a pending attack against the viewer, naming the attacker", () => {
    const a = ask("under_attack");
    expect(a.answer).toContain("Rival is attacking plot 1");
    expect(a.focus?.plotId).toBe(1);
  });

  it("reports calmly when nobody is attacking", () => {
    const calm = state({
      battles: [],
      parcels: state().parcels.map((p) => ({ ...p, activeBattleId: null })),
    } as Partial<GameState>);
    expect(ask("under_attack", calm).answer).toBe("No one is attacking you right now.");
  });

  it("names a territory under attack before a low-defence one with a lower plot number", () => {
    // Plot 1 is undefended but calm; plot 2 is under attack. Attention must point at plot 2.
    const s = state({ battles: [] } as Partial<GameState>);
    const ordered = { ...s, parcels: s.parcels.map((p) => (p.id === "p1" ? { ...p, defenseLevel: 0 } : p)) } as GameState;
    const a = ask("attention", ordered);
    expect(a.focus?.plotId).toBe(2);
    expect(a.answer).toContain("Plot 2");
  });

  it("recognises everyday phrasings of the under-attack question", () => {
    expect(questionFromText("Is anyone attacking me?")).toBe("under_attack");
    expect(questionFromText("Who is attacking my land?")).toBe("under_attack");
  });

  it("still names a contested plot when the pending attack targets a plot the viewer no longer owns", () => {
    const s = state({
      battles: [{ id: "b-gone", attackerId: "rival", defenderId: "me", targetParcelId: "rival-land", status: "pending", resolveTs: NOW + 60_000 }],
    } as Partial<GameState>);
    const a = ask("under_attack", s);
    expect(a.focus?.plotId).toBe(2);
    expect(a.evidencePlotIds).toContain(2);
    expect(a.answer).not.toContain("unknown");
  });

  it("never says \"unknown plot\": a pending attack on a lost plot is described as such", () => {
    const s2 = state({
      battles: [{ id: "b-lost", attackerId: "rival", defenderId: "me", targetParcelId: "rival-land", status: "pending", resolveTs: NOW + 60_000 }],
      parcels: state().parcels.map((p) => (p.id === "p2" ? { ...p, activeBattleId: null } : p)),
    } as Partial<GameState>);
    const a = ask("under_attack", s2);
    expect(a.answer).toContain("no longer hold");
    expect(a.answer).not.toContain("unknown");
    expect(a.focus).toBeNull();
  });

  it("reports a live attack on an owned plot even when a pending attack on a lost plot resolves sooner", () => {
    const s3 = state({
      battles: [
        { id: "b-lost", attackerId: "rival", defenderId: "me", targetParcelId: "rival-land", status: "pending", resolveTs: NOW + 60_000 },
        { id: "b-owned", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW + 300_000 },
      ],
      parcels: state().parcels.map((p) => (p.id === "p2" ? { ...p, activeBattleId: null } : p)),
    } as Partial<GameState>);
    const a = ask("under_attack", s3);
    expect(a.focus?.plotId).toBe(1);
    expect(a.answer).toContain("plot 1");
  });

  it("routes vulnerability and expansion questions even when they mention attacks", () => {
    expect(questionFromText("Which territory is most vulnerable to attack?")).toBe("vulnerable");
    expect(questionFromText("Where should I expand my attack force?")).toBe("expand");
  });

  it("does not call a Commander ready when the storage lock sits on the commanders list", () => {
    // Real storage shape: deploy locks the matching entry in player.commanders, not the singular field.
    const me = state().players[0];
    const real = state({
      players: [
        { ...me, commander: { id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: null },
          commanders: [{ id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: NOW + 3_600_000 }] },
        state().players[1],
      ],
    } as Partial<GameState>);
    const a = ask("civilization", real);
    expect(a.answer).not.toContain("is ready");
    expect(a.answer).toContain("deployed");
  });

  it("routes 'under attack' questions to the under-attack answer, even when they say which territory", () => {
    expect(questionFromText("Which territory is under attack?")).toBe("under_attack");
    expect(questionFromText("Can I afford to defend against attacks?")).toBe("under_attack");
  });

  it("routes plain expansion and upgrade phrasings (no control characters in the patterns)", () => {
    expect(questionFromText("Where can I expand?")).toBe("expand");
    expect(questionFromText("Expand please")).toBe("expand");
    expect(questionFromText("Which plot should I claim?")).toBe("expand");
    expect(questionFromText("What can I upgrade?")).toBe("afford_upgrade");
  });

  it("cites every plot the under-attack answer mentions, so the globe highlights them all", () => {
    // Plot 1 is under a pending attack; plot 2 is contested with no matching record.
    const both = state({ battles: [{ id: "b-two", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW + 60_000 }] } as Partial<GameState>);
    const a = ask("under_attack", both);
    expect(a.answer).toContain("plot 1");
    expect(a.answer).toContain("Plot 2 is in a battle now");
    expect(a.evidencePlotIds).toEqual(expect.arrayContaining([1, 2]));
  });

  it("treats 'vulnerable to attack' as a vulnerability question", () => {
    expect(questionFromText("Is anything vulnerable to attack?")).toBe("vulnerable");
  });

  it("cites each plot once when the only battle is the plot the answer names", () => {
    const onlyContested = state({ battles: [] } as Partial<GameState>);
    const a = ask("under_attack", onlyContested);
    expect(a.evidencePlotIds).toEqual([2]);
  });

  it("names every plot in battle, not only the first", () => {
    const two = state({
      battles: [{ id: "b-one", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW + 60_000 }],
      parcels: state().parcels.map((p) => (p.id === "p1" ? { ...p, activeBattleId: "b-one" } : p)),
    } as Partial<GameState>);
    const a = ask("under_attack", two);
    expect(a.answer).toContain("plot 1");
    expect(a.answer).toContain("Plot 2 is in a battle now");
    expect(a.evidencePlotIds).toEqual([1, 2]);
  });

  it("does not report a Commander deployed from a stale singular field when the list entry is unlocked", () => {
    const me = state().players[0];
    const stale = state({
      players: [
        { ...me, commander: { id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: NOW + 3_600_000 },
          commanders: [{ id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: null }] },
        state().players[1],
      ],
    } as Partial<GameState>);
    const a = ask("civilization", stale);
    expect(a.answer).toContain("is ready");
    expect(a.answer).not.toContain("deployed");
  });

  it("does not recommend a defence upgrade the viewer cannot afford", () => {
    const poor = state({
      players: [{ ...state().players[0], iron: 10, fuel: 5 }, state().players[1]],
    } as Partial<GameState>);
    const a = ask("afford_upgrade", poor);
    expect(a.answer).toContain("nothing yet");
    expect(a.answer).not.toContain("best place for a defence upgrade");
  });

  it("lists contested plots in plot order whatever order storage returns them in", () => {
    const reversed = state({
      battles: [],
      parcels: [...state().parcels].reverse().map((p) => (p.ownerId === "me" ? { ...p, activeBattleId: "b-x" } : p)),
    } as Partial<GameState>);
    const a = ask("under_attack", reversed);
    expect(a.evidencePlotIds).toEqual([1, 2]);
    expect(a.answer.indexOf("Plot 1")).toBeLessThan(a.answer.indexOf("Plot 2"));
  });

  it("routes 'what can I afford to defend against attacks' to under attack", () => {
    expect(questionFromText("What can I afford to defend against attacks?")).toBe("under_attack");
  });

  it("does not route 'invulnerable' to the vulnerability answer", () => {
    expect(questionFromText("Am I invulnerable right now?")).not.toBe("vulnerable");
  });

  it("does not route questions about plots already held to expansion", () => {
    expect(questionFromText("Which plots did I claim?")).not.toBe("expand");
  });

  it("routes 'can I afford to build defences against attacks' to under attack", () => {
    expect(questionFromText("Can I afford to build defences against attacks?")).toBe("under_attack");
  });

  it("gives the lowest-defence focus a neutral label when no defence upgrade is affordable", () => {
    const poor = state({
      players: [{ ...state().players[0], iron: 10, fuel: 5 }, state().players[1]],
    } as Partial<GameState>);
    const a = ask("afford_upgrade", poor);
    expect(a.focus?.reason).not.toContain("upgrade candidate");
  });

  it("does not route 'reclaim' to expansion", () => {
    expect(questionFromText("Which plots can I reclaim?")).toBeNull();
  });

  it("does not call a deployed Commander ready", () => {
    const deployed = state({
      players: [
        { ...state().players[0], commander: { id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: NOW + 3_600_000 } },
        state().players[1],
      ],
    } as Partial<GameState>);
    const a = ask("civilization", deployed);
    expect(a.answer).not.toContain("is ready");
    expect(a.answer).toContain("deployed");
  });

  it("never recommends a plot that is not for sale", () => {
    const onlyUnpriced = state({
      parcels: state().parcels.map((p) => (p.id === "u-far" || p.id === "u-mid" ? { ...p, purchasePriceAlgo: null } : p)),
    } as Partial<GameState>);
    const a = ask("expand", onlyUnpriced);
    expect(a.focus).toBeNull();
    expect(a.answer).toBe("No unclaimed land is available right now.");
  });

  it("does not name a lost plot while an owned plot is in a battle", () => {
    const s4 = state({
      battles: [{ id: "b-lost2", attackerId: "rival", defenderId: "me", targetParcelId: "rival-land", status: "pending", resolveTs: NOW + 60_000 }],
    } as Partial<GameState>);
    const a = ask("under_attack", s4);
    expect(a.answer).not.toContain("no longer hold");
    expect(a.answer).toContain("Plot 2 is in a battle now");
    expect(a.focus?.plotId).toBe(2);
  });

  it("says no unclaimed land is available, not that it is out of reach", () => {
    const full = state({ parcels: state().parcels.map((p) => (p.ownerId ? p : { ...p, ownerId: "rival" })) } as Partial<GameState>);
    expect(ask("expand", full).answer).toBe("No unclaimed land is available right now.");
  });

  it("still answers when a territory is contested but no matching attack record exists", () => {
    const orphan = state({ battles: [] } as Partial<GameState>); // p2 is contested, no battle record
    const a = ask("under_attack", orphan);
    expect(a.answer).toContain("Plot 2 is in a battle now");
    expect(a.answer).not.toBe("");
    expect(a.focus?.plotId).toBe(2);
  });

  it("answers the attention and vulnerability questions for a contested territory without a record", () => {
    const orphan = state({ battles: [] } as Partial<GameState>);
    expect(ask("attention", orphan).answer).toContain("Plot 2");
    expect(ask("vulnerable", orphan).answer).toContain("plot 2");
  });

  it("names a contested territory as most vulnerable before a merely weak one", () => {
    const a = ask("vulnerable");
    expect(a.focus?.plotId).toBe(2);
    expect(a.answer).toContain("under attack now");
  });

  it("never reveals another player's economy", () => {
    for (const q of ["civilization", "afford_upgrade", "attention", "vulnerable", "under_attack", "expand"] as const) {
      expect(JSON.stringify(ask(q))).not.toContain("987654");
    }
  });

  it("is deterministic for the same state and time", () => {
    expect(ask("expand")).toEqual(ask("expand"));
  });
});
