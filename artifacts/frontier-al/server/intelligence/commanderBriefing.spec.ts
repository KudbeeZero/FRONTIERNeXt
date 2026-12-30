import { describe, it, expect } from "vitest";
import type { GameState } from "@shared/schema";
import { buildCommanderBriefing, MAX_TROOPS_PER_ATTACK } from "./commanderBriefing";

const NOW = 1_000_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function parcel(id: string, plotId: number, ownerId: string | null, over: Record<string, unknown> = {}) {
  return {
    id, plotId, ownerId, biome: "plains", defenseLevel: 2, activeBattleId: null,
    lat: 0, lng: 0, improvements: [], ...over,
  };
}

function fixture(over: Partial<GameState> & Record<string, unknown> = {}): GameState {
  const me = {
    id: "me", name: "Me", isAI: false, iron: 300, fuel: 200, crystal: 9, ascend: 42,
    commander: { id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: null },
  };
  const rival = {
    id: "rival", name: "Rival", isAI: false, iron: 987654, fuel: 111111, crystal: 5, ascend: 7,
    commander: null,
  };
  return {
    parcels: [
      parcel("p1", 1, "me", { biome: "forest", defenseLevel: 4 }),
      parcel("p2", 2, "me", { biome: "desert", defenseLevel: 1, activeBattleId: "b-live" }),
      parcel("p3", 3, "rival", { defenseLevel: 9 }),
    ],
    players: [me, rival],
    battles: [
      { id: "b-threat", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW + 60_000 },
      { id: "b-old", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW - 1 },
      { id: "b-done", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "resolved", resolveTs: NOW + 5 },
    ],
    events: [
      { id: "e1", type: "mine", playerId: "me", description: "mined 12 iron", timestamp: NOW - 2 * 3600_000 },
      { id: "e2", type: "battle_resolved", playerId: "me", description: "held plot 2", timestamp: NOW - 3 * 3600_000 },
      { id: "e3", type: "mine", playerId: "me", description: "too old", timestamp: NOW - 3 * DAY },
      { id: "e4", type: "mine", playerId: "rival", description: "rival mined", timestamp: NOW - 3600_000 },
    ],
    leaderboard: [], currentTurn: 1, lastUpdateTs: NOW, totalPlots: 3, claimedPlots: 2,
    ascendTotalSupply: 1, ascendCirculating: 1, currentSeason: null,
    ...over,
  } as unknown as GameState;
}

describe("commander briefing", () => {
  it("summarises the viewer's own parcels and computes affordable troops from the attack cost", () => {
    const b = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(b.owned.parcels).toBe(2);
    expect(b.owned.byBiome).toEqual({ forest: 1, desert: 1 });
    expect(b.owned.averageDefense).toBe(2.5);
    // iron 300 / 30 = 10, fuel 200 / 20 = 10, cap 10 → 10 troops, limited by the cap.
    expect(b.affordable).toEqual({ troops: MAX_TROOPS_PER_ATTACK, limitedBy: "cap" });
  });

  it("limits affordable troops by whichever resource runs out first", () => {
    const b = buildCommanderBriefing({
      state: fixture({ players: [{ ...fixture().players[0], iron: 90, fuel: 500 }, fixture().players[1]] } as Partial<GameState>),
      viewerId: "me", now: NOW, since: NOW - DAY,
    });
    expect(b.affordable).toEqual({ troops: 3, limitedBy: "iron" });
  });

  it("never reveals another player's economy", () => {
    const b = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    const text = JSON.stringify(b);
    expect(text).not.toContain("987654");
    expect(text).not.toContain("111111");
  });

  it("flags territories under attack and low defence", () => {
    const b = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(b.attention).toEqual([
      { parcelId: "p2", plotId: 2, reason: "under attack now" },
    ]);
  });

  it("lists only pending, unresolved attacks against the viewer, with the attacker's name", () => {
    const b = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(b.threats).toEqual([
      { battleId: "b-threat", targetParcelId: "p1", attackerName: "Rival", resolvesAt: NOW + 60_000 },
    ]);
  });

  it("reports the viewer's own events inside the offline window and nothing else", () => {
    const b = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(b.offline.byType).toEqual({ mine: 1, battle_resolved: 1 });
    expect(b.offline.recent.map((e) => e.type)).toEqual(["mine", "battle_resolved"]);
    expect(b.offline.complete).toBe(true); // the feed reaches back past the 24 h window start
  });

  it("never passes battle text through, so pillage amounts stay private", () => {
    const s = fixture({
      events: [
        { id: "e9", type: "battle_resolved", playerId: "me", description: "Raid won at plot #7. The plot keeps its owner. Pillaged: 412 iron, 90 fuel, 3 crystal.", timestamp: NOW - 3600_000 },
      ],
    } as Partial<GameState>);
    const text = JSON.stringify(buildCommanderBriefing({ state: s, viewerId: "me", now: NOW, since: NOW - DAY }));
    expect(text).not.toContain("412");
    expect(text).not.toContain("Pillaged");
  });

  it("says when the event window is not fully covered by the events the state carries", () => {
    const covered = buildCommanderBriefing({ state: fixture({ events: [
      { id: "old", type: "mine", playerId: "me", description: "", timestamp: NOW - 5 * DAY },
    ] } as Partial<GameState>), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(covered.offline.complete).toBe(true);
    const partial = buildCommanderBriefing({ state: fixture({ events: [
      { id: "new", type: "mine", playerId: "me", description: "", timestamp: NOW - 3600_000 },
    ] } as Partial<GameState>), viewerId: "me", now: NOW, since: NOW - 3 * DAY });
    expect(partial.offline.complete).toBe(false);
  });

  it("breaks timestamp ties by id, so the same events and battles give the same briefing in any order", () => {
    const tied = fixture({
      battles: [
        { id: "b-b", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW + 60_000 },
        { id: "b-a", attackerId: "rival", defenderId: "me", targetParcelId: "p1", status: "pending", resolveTs: NOW + 60_000 },
      ],
      events: Array.from({ length: 12 }, (_, i) => ({
        id: "ev-" + String(i).padStart(2, "0"), type: "mine", playerId: "me", description: "", timestamp: NOW - 3600_000,
      })),
    } as Partial<GameState>);
    const shuffled = { ...tied, battles: [...tied.battles].reverse(), events: [...tied.events].reverse() } as GameState;
    const a = buildCommanderBriefing({ state: tied, viewerId: "me", now: NOW, since: NOW - DAY });
    const b = buildCommanderBriefing({ state: shuffled, viewerId: "me", now: NOW, since: NOW - DAY });
    expect(b).toEqual(a);
    expect(a.threats.map((t) => t.battleId)).toEqual(["b-a", "b-b"]);
  });

  it("treats an empty event feed as incomplete, the conservative reading, and says so", () => {
    const empty = buildCommanderBriefing({ state: fixture({ events: [] } as Partial<GameState>), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(empty.offline.complete).toBe(false);
    expect(empty.offline.coveredFrom).toBeNull();
  });

  it("gives the same output whatever order the parcels arrive in", () => {
    // A second low-defence territory makes the attention list order depend on input order if unsorted.
    const base = fixture({ parcels: [
      ...fixture().parcels,
      parcel("p4", 4, "me", { lat: 1, lng: 1, defenseLevel: 0, biome: "tundra" }),
    ] } as Partial<GameState>);
    const reversed = { ...base, parcels: [...base.parcels].reverse() } as GameState;
    expect(buildCommanderBriefing({ state: reversed, viewerId: "me", now: NOW, since: NOW - DAY }))
      .toEqual(buildCommanderBriefing({ state: base, viewerId: "me", now: NOW, since: NOW - DAY }));
  });

  it("reports the active Commander and marks production as pending rather than estimating it", () => {
    const b = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(b.activeCommander).toEqual({ id: "cmd-1", tier: "reaper", attackBonus: 30, lockedUntil: null });
    expect(b.production.status).toBe("pending");
  });

  it("is deterministic for the same state and time", () => {
    const a = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    const c = buildCommanderBriefing({ state: fixture(), viewerId: "me", now: NOW, since: NOW - DAY });
    expect(c).toEqual(a);
  });

  it("refuses a viewer with no player record instead of inventing one", () => {
    expect(() => buildCommanderBriefing({ state: fixture(), viewerId: "ghost", now: NOW, since: NOW - DAY }))
      .toThrow(/no player record/);
  });
});
