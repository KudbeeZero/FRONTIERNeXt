import { describe, expect, it } from "vitest";
import type { Battle, GameEvent, GameState } from "@shared/schema";
import { StateFeed } from "../stateFeed";
import { scopeGameStateFor } from "../stateScope";
import { battleEventForViewer, battleForViewer, storedReplayForViewer, type StoredReplay } from "./disclosure";

const running: Battle = {
  id: "b1", attackerId: "att", defenderId: "def", targetParcelId: "p1", sourceParcelId: "p2", attackerPower: 417, defenderPower: 158, troopsCommitted: 73,
  resourcesBurned: { iron: 3111, fuel: 2222 }, crystalBurned: 919, commanderId: "officer-9", influenceDamage: 27, startTs: 1, resolveTs: 2, status: "pending",
};
const decided: Battle = { ...running, id: "b2", status: "resolved", outcome: "attacker_wins", randFactor: 4 };
const won: GameEvent = { id: "e1", type: "battle_resolved", playerId: "att", battleId: "b2", parcelId: "p1", timestamp: 3, description: "Raid won at plot #7. The plot keeps its owner. Pillaged: 611 iron, 512 fuel, 413 crystal. Dee suffers morale debuff and attack cooldown." };
const secrets = ["73", "3111", "2222", "919", "officer-9", "27", "611", "512", "413", "morale"];
const told = (x: unknown) => secrets.filter((s) => JSON.stringify(x).includes(s));
const player = (id: string) => ({ id, name: id, isAI: false, iron: 0, fuel: 0, crystal: 0, ascend: 0, ownedParcels: [], testnetProgress: [] });
const state = { parcels: [], players: ["att", "def", "other"].map(player), battles: [running, decided], events: [won], lastUpdateTs: 1 } as unknown as GameState;

describe("who may know what about a battle", () => {
  it("tells both sides everything the battle report holds", () => {
    for (const side of ["att", "def"]) { expect(battleForViewer(running, side)).toBe(running); expect(battleEventForViewer(won, decided, side)).toBe(won); }
  });
  it.each(["other", null])("tells %s neither forces, officer nor haul", (who) => {
    expect(told([battleForViewer(running, who), battleForViewer(decided, who), battleEventForViewer(won, decided, who), battleEventForViewer(won, undefined, who)])).toEqual([]);
  });
  it("keeps the strengths from outsiders until the battle is decided", () => {
    expect(battleForViewer(running, "other")).toMatchObject({ attackerPower: 0, defenderPower: 0, forcesHidden: true });
    expect(battleForViewer(decided, "other")).toMatchObject({ attackerPower: 417, defenderPower: 158, randFactor: 4, outcome: "attacker_wins" });
  });
  it("gives a stored replay whole to the two sides only, and nothing to an unknown battle", () => {
    const r: StoredReplay = { battleId: "b2", attackerName: "A", defenderName: "D", attackerPower: 417, defenderPower: 158, randFactor: 4, outcome: "attacker_wins", plotId: 7, biome: "plains", resolvedAt: 2, pillagedIron: 611, pillagedFuel: 512, pillagedCrystal: 413, log: [{ phase: "x", message: "73 troops" }] };
    expect(storedReplayForViewer(r, decided, "def")).toBe(r);
    for (const v of [storedReplayForViewer(r, decided, "other"), storedReplayForViewer(r, decided, null), storedReplayForViewer(r, null, "att")]) { expect(told(v)).toEqual([]); expect(v.attackerPower).toBe(417); }
  });
  it("holds in the game state and in every push, for each account separately", async () => {
    expect(told(scopeGameStateFor(state, "other"))).toEqual([]);
    expect(told(scopeGameStateFor(state, null))).toEqual([]);
    expect(told(scopeGameStateFor(state, "att")).length).toBe(secrets.length);
    let world = { ...state, battles: [], events: [] } as GameState;
    const feed = new StateFeed(async () => world);
    await feed.refresh();
    const stamps = ["att", "other"].map((v) => feed.snapshot(v).sync);
    world = state;
    feed.markStale();
    await feed.refresh();
    const [mine, theirs] = stamps.map((s, i) => feed.delta(s, ["att", "other"][i]));
    expect(told(mine).length).toBe(secrets.length);
    expect(theirs!.battles).toHaveLength(2);
    expect(told(theirs)).toEqual([]);
    // One account's stamp is no use to another: a change of account starts from its own snapshot.
    expect(feed.delta(stamps[0], "other")).toBeNull();
    expect(told(feed.snapshot("other"))).toEqual([]);
  });
});
