import { describe, expect, it } from "vitest";
import type { Battle, LandParcel } from "@shared/schema";
import type { BattleResult } from "@shared/battlefront";
import { resolvedSequence, type StoredReplay } from "./resolvedSequence";

const battle = { id: "old-battle", troopsCommitted: 3, commanderId: null } as unknown as Battle;
const replay: StoredReplay = { attackerPower: 62, defenderPower: 48, randFactor: 2, outcome: "attacker_wins", pillagedIron: 27, pillagedFuel: 0, pillagedCrystal: 0 };
const names = { attacker: "Ada", defender: "Bo" };
// Fortified after the battle was fought.
const fortifiedSince = { id: "p", plotId: 412, biome: "forest", lat: 0, lng: 0, improvements: [{ type: "turret", level: 3 }, { type: "shield_gen", level: 2 }] } as unknown as LandParcel;
const bare = { ...fortifiedSince, improvements: [] } as LandParcel;

describe("replaying an old battle", () => {
  it("does not show works built since", () => {
    expect(resolvedSequence(battle, replay, null, names, fortifiedSince)).toEqual(resolvedSequence(battle, replay, null, names, bare));
  });
  it("says the terrain is unrecorded rather than showing the plot's present one", () => {
    const sequence = resolvedSequence(battle, replay, null, names, fortifiedSince)!;
    expect(sequence.biome).toBe("unrecorded");
    expect(JSON.stringify(sequence.beats)).not.toContain("forest");
  });
  it("plays the server's recorded sequence when there is one", () => {
    const sequence = { beats: [] };
    expect(resolvedSequence(battle, replay, { sequence } as unknown as BattleResult, names, fortifiedSince)).toBe(sequence);
  });
  it("shows nothing without a record", () => {
    expect(resolvedSequence(battle, null, null, names, fortifiedSince)).toBeNull();
  });
});
