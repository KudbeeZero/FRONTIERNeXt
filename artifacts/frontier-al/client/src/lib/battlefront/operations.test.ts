import { describe, expect, it } from "vitest";
import type { Readiness } from "@shared/battlefront";
import type { Battle, LandParcel } from "@shared/schema";
import { defences, operationState, ownBattles, upcoming } from "./operations";

const T = 1_000_000;
const battle = (id: string, o: Partial<Battle> = {}) => ({ id, attackerId: "me", defenderId: "you", targetParcelId: "p", startTs: T - 100, resolveTs: T + 100, status: "pending", ...o }) as Battle;
const plot = (id: string, plotId: number, defenseLevel: number, o: Partial<LandParcel> = {}) => ({ id, plotId, defenseLevel, improvements: [], ironStored: 0, fuelStored: 0, crystalStored: 0, ...o }) as unknown as LandParcel;

describe("a battle in words", () => {
  it("depends on whose side you are on", () => {
    expect(operationState(battle("1"), "me", T)).toBe("in_progress");
    expect(operationState(battle("1"), "you", T)).toBe("defending");
    const won = battle("1", { status: "resolved", outcome: "attacker_wins" });
    expect([operationState(won, "me", T), operationState(won, "you", T), operationState(won, "other", T)]).toEqual(["won", "lost", "decided"]);
  });
  it("never guesses a result: past its time but unsettled is awaiting", () => expect(operationState(battle("1", { resolveTs: T }), "me", T)).toBe("awaiting"));
});

describe("the lists", () => {
  it("hold only this player's battles, in useful order", () => {
    const all = [battle("late", { resolveTs: T + 900 }), battle("soon"), battle("not mine", { attackerId: "x", defenderId: "y" }), battle("old", { status: "resolved", resolveTs: 1 }), battle("new", { status: "resolved", resolveTs: 5 })];
    const { running, decided } = ownBattles(all, "me");
    expect(running.map((b) => b.id)).toEqual(["soon", "late"]);
    expect(decided.map((b) => b.id)).toEqual(["new", "old"]);
  });
  it("say what happens next, soonest first, and drop what is over", () => {
    const readiness = { leaders: [{ id: "a", name: "Ada", readyAt: T + 50 }, { id: "b", name: "Bo", readyAt: null }], cooldownUntil: T - 1, moraleUntil: T + 10 } as unknown as Readiness;
    const next = upcoming({ running: [battle("1")], readiness, playerId: "me", plotOf: () => 7, now: T });
    expect(next.map((e) => e.id)).toEqual(["morale", "a", "1"]);
    expect(next[2].text).toBe("Your raid on plot #7 is decided");
  });
  it("puts the plot under attack first, then the weakest, with what a raid would take today", () => {
    const list = defences([plot("strong", 1, 5), plot("weak", 2, 1, { ironStored: 100 }), plot("hit", 3, 9)], [battle("1", { targetParcelId: "hit" })]);
    expect(list.map((d) => d.parcel.id)).toEqual(["hit", "weak", "strong"]);
    expect(list[1].atRisk).toEqual({ iron: 30, fuel: 0, crystal: 0 });
  });
});
