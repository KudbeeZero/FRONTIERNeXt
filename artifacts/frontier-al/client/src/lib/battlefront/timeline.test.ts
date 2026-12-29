import { describe, expect, it } from "vitest";
import type { Battle } from "@shared/schema";
import { debriefFor, pendingState, placeEvents } from "./timeline";

const battle = { id: "b", attackerId: "a", defenderId: "d", startTs: 1_000, resolveTs: 601_000, status: "pending", attackerPower: 50, defenderPower: 40, troopsCommitted: 3, resourcesBurned: { iron: 90, fuel: 60 } } as Battle;

describe("a battle in progress", () => {
  it("reports only time", () => {
    expect(pendingState(battle, 301_000)).toEqual({ progress: 0.5, remainingMs: 300_000, awaiting: false });
    expect(pendingState(battle, 700_000)).toEqual({ progress: 1, remainingMs: 0, awaiting: true });
  });
  it("carries no outcome, roll or odds, even if the record had them", () => {
    const leaked = pendingState({ ...battle, randFactor: 4, outcome: "attacker_wins" }, 2_000);
    expect(Object.keys(leaked).sort()).toEqual(["awaiting", "progress", "remainingMs"]);
  });
});

const replay = { attackerName: "Ada", defenderName: "Bo", plotId: 7, attackerPower: 52, defenderPower: 40, randFactor: 4, outcome: "attacker_wins" as const, pillagedIron: 30, pillagedFuel: 2, pillagedCrystal: 0, influenceDamage: 15, log: [{ phase: "power_calc", message: "Ada committed 3 troops" }] };

describe("the debrief", () => {
  it("reads the same record from each side", () => {
    expect(debriefFor(replay, battle, "a")).toMatchObject({ side: "attacker", won: true, title: "Raid successful" });
    expect(debriefFor(replay, battle, "d")).toMatchObject({ side: "defender", won: false, title: "Defences breached" });
    expect(debriefFor({ ...replay, outcome: "defender_wins" }, battle, "d")).toMatchObject({ won: true, title: "Defence held" });
    expect(debriefFor(replay, battle, "z")).toMatchObject({ side: "observer", won: null });
  });
  it("lists the recorded figures and lines; influence damage is the record's, never the copy taken while the battle ran", () => {
    const d = debriefFor(replay, battle, "a");
    expect(d.spoils).toEqual({ iron: 30, fuel: 2, crystal: 0 });
    expect(d.lines).toEqual(["Ada committed 3 troops"]);
    // The game state may still hold the running battle, which carries 0.
    expect(debriefFor(replay, { ...battle, influenceDamage: 0 }, "a").influenceDamage).toBe(15);
    expect(debriefFor({ ...replay, outcome: "defender_wins" }, battle, "a").influenceDamage).toBeNull();
  });
});

describe("recorded events on the playback", () => {
  const beats = [{ kind: "launch", startMs: 1_000 }, { kind: "impact", startMs: 9_000 }];
  const event = (at: number, kind: "built" | "launched" | "resolved" = "built") => ({ at, kind, by: "defender" as const, text: kind + at });
  it("places each between launch and impact by when it really happened", () => {
    const placed = placeEvents([event(150), event(100, "launched"), event(300, "resolved"), event(250)], 100, 300, beats);
    expect(placed.map((e) => [e.text, e.playAt])).toEqual([["built150", 3_000], ["built250", 7_000]]);
  });
});
