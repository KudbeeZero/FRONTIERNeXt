import { describe, expect, it } from "vitest";
import type { LandParcel } from "@shared/schema";
import { consequences, defenderOptions, haulText, influenceDamage, plunder, withIntel } from "./situation";

const parcel = (over: Partial<LandParcel> = {}) => ({
  id: "t", plotId: 7, lat: 0, lng: 0, ownerId: "d", defenseLevel: 5, influence: 100, ironStored: 101, fuelStored: 9, crystalStored: 0, improvements: [], ...over,
}) as unknown as LandParcel;
const battle = { status: "pending", resolveTs: 600_000, defenderId: "d" };
const options = (p: LandParcel, viewer: Partial<{ consecutiveLosses: number; attackCooldownUntil: number }> = {}) => defenderOptions(p, { id: "d", ...viewer }, battle, 1_000);
const turret = (level: number) => ({ type: "turret", level }) as LandParcel["improvements"][number];

describe("what a battle would cost and change", () => {
  it("reads influence damage through the shared rules", () => {
    expect(influenceDamage(parcel())).toBe(15);
    expect(influenceDamage(parcel({ improvements: [turret(3), turret(2)] }))).toBe(12);
    expect(influenceDamage(parcel({ improvements: [turret(100)] }))).toBe(3);
  });
  it("takes 30% of what is stored, rounded down", () => {
    expect(plunder(parcel())).toEqual({ iron: 30, fuel: 2, crystal: 0 });
  });
  it("says ownership stays, defence halves, and neighbours within reach lose one", () => {
    const near = parcel({ id: "n", plotId: 8, lat: 3 }), far = parcel({ id: "f", plotId: 9, lat: 6 }), other = parcel({ id: "o", ownerId: "x", lat: 1 });
    const c = consequences(parcel(), [parcel(), near, far, other]);
    expect(c).toMatchObject({ defenseAfter: 2, influenceAfter: 85, neighboursHit: [8] });
    expect(consequences(parcel({ defenseLevel: 1 }), []).defenseAfter).toBe(1);
  });
  // Some game state reaches the browser without these fields; a missing value is unknown, never zero.
  it("says unknown where the plot's figures were not sent", () => {
    const bare = parcel({ ironStored: undefined, fuelStored: undefined, crystalStored: undefined, improvements: undefined, defenseLevel: undefined, influence: undefined });
    expect(consequences(bare, [bare])).toMatchObject({ haul: null, defenseAfter: null, influenceAfter: null, influenceDamage: null });
    expect(haulText(plunder(bare))).toBe("hidden");
    expect(options(bare).map((o) => o.kind)).toEqual(["fortify", "counter"]);
    expect(JSON.stringify(options(bare))).not.toContain("NaN");
  });
  it("tells a defender only what still changes something, never the result", () => {
    const full = options(parcel({ improvements: [] }));
    expect(full.map((o) => o.kind)).toEqual(["collect", "fortify", "counter"]);
    expect(full[0].effect).toContain("30 iron, 2 fuel");
    expect(options(parcel({ ironStored: 0, fuelStored: 0 })).map((o) => o.kind)).toEqual(["fortify", "counter"]);
    expect(JSON.stringify(full)).not.toMatch(/win|chance|odds/i);
  });
  it("offers no fortifying once damage is at its floor, and no counterattack during a cooldown", () => {
    expect(options(parcel({ improvements: [turret(100)] })).map((o) => o.kind)).toEqual(["collect", "counter"]);
    expect(options(parcel(), { attackCooldownUntil: 5_000 }).find((o) => o.kind === "counter")).toMatchObject({ available: false });
  });
  it("names the penalty a lost defence would bring, from the losses in a row so far", () => {
    expect(options(parcel(), { consecutiveLosses: 1 }).find((o) => o.kind === "counter")!.effect).toMatch(/4 min attack cooldown.*7\.5 min/);
  });
  it("offers nothing to anyone but the defender of a running battle", () => {
    expect(defenderOptions(parcel(), { id: "someone" }, battle, 1_000)).toEqual([]);
    expect(defenderOptions(parcel(), { id: "d" }, battle, 600_000)).toEqual([]);
  });
  // The server sends a rival's stores as 0 (server/stateScope.ts): that 0 is not a figure.
  it("never reads a rival's stores from game state", () => {
    const rival = parcel({ ironStored: 0, fuelStored: 0, crystalStored: 0 });
    expect(haulText(plunder(withIntel(rival, "me", [])))).toBe("hidden");
    const listed = withIntel(rival, "me", [{ id: "t", ironStored: 500, fuelStored: 300, crystalStored: 101 }]);
    expect(plunder(listed)).toEqual({ iron: 150, fuel: 90, crystal: 30 });
  });
  it("reads the viewer's own stores from game state", () => {
    expect(plunder(withIntel(parcel(), "d", []))).toEqual({ iron: 30, fuel: 2, crystal: 0 });
  });
});
