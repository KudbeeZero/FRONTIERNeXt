import { describe, expect, it } from "vitest";
import type { Battle } from "@shared/schema";
import { debriefFor, pendingState } from "./timeline";
import { nextActions } from "./timeline";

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

const replay = { attackerName: "Ada", defenderName: "Bo", plotId: 7, attackerPower: 52, defenderPower: 40, randFactor: 4, outcome: "attacker_wins" as const, pillagedIron: 30, pillagedFuel: 2, pillagedCrystal: 0, log: [{ phase: "power_calc", message: "Ada committed 3 troops" }] };

describe("the debrief", () => {
  it("reads the same record from each side", () => {
    expect(debriefFor(replay, battle, "a")).toMatchObject({ side: "attacker", won: true, title: "Raid successful" });
    expect(debriefFor(replay, battle, "d")).toMatchObject({ side: "defender", won: false, title: "Defences breached" });
    expect(debriefFor({ ...replay, outcome: "defender_wins" }, battle, "d")).toMatchObject({ won: true, title: "Defence held" });
    expect(debriefFor(replay, battle, "z")).toMatchObject({ side: "observer", won: null });
  });
  it("lists the recorded figures and lines, and influence damage only when the row has it", () => {
    const d = debriefFor(replay, battle, "a");
    expect(d.spoils).toEqual({ iron: 30, fuel: 2, crystal: 0 });
    expect(d.lines).toEqual(["Ada committed 3 troops"]);
    expect(d.influenceDamage).toBeNull();
    expect(debriefFor(replay, { ...battle, influenceDamage: 12 }, "a").influenceDamage).toBe(12);
  });
});

describe("what can be done after a battle", () => {
  const plotOf = { id: "t", plotId: 7 };
  it("offers a defender who lost the ground to rebuild it", () => {
    expect(nextActions({ side: "defender", won: false, target: plotOf, commanderBackAt: null }).map((a) => a.kind)).toEqual(["rebuild", "planet"]);
  });
  it("offers the attacker the plot again, with when the commander returns", () => {
    const actions = nextActions({ side: "attacker", won: true, target: plotOf, commanderBackAt: 99_000 });
    expect(actions.map((a) => a.kind)).toEqual(["again", "planet"]);
    expect(actions[0]).toMatchObject({ availableAt: 99_000 });
  });
  it("offers only the way back to everyone else", () => {
    expect(nextActions({ side: null, won: null, target: plotOf, commanderBackAt: null }).map((a) => a.kind)).toEqual(["planet"]);
    expect(nextActions({ side: "defender", won: true, target: plotOf, commanderBackAt: null }).map((a) => a.kind)).toEqual(["planet"]);
  });
});
